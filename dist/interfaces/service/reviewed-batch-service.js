import { randomBytes, randomUUID, timingSafeEqual, verify } from 'node:crypto';
import { chmodSync, closeSync, fsyncSync, lstatSync, openSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createConnection, createServer } from 'node:net';
import { dirname, join } from 'node:path';
import { isValidAssetId, parseAssetBytes } from '../../core/assets/index.js';
import { explicitScopePublicTrust } from '../../core/project-scope-review/detached.js';
import { inspectReviewedDispatchExecutor, prepareSyntheticDispatchPermit } from '../../adapters/playwright/reviewed-dispatch.js';
import { prepareReviewedDispatchBatch, superviseReviewedDispatchBatch } from '../cli/reviewed-dispatch-batch.js';
import { loadReviewFile } from '../cli/review-bundle.js';
import { assembleReviewedDispatchRun } from '../cli/reviewed-dispatch-run.js';
import { encodeReviewedBatchReport, validateReviewedBatchReport } from '../../core/table-batch-results/reviewed-dispatch-report.js';
const deny = () => { throw Error('reviewed-batch-service-denied'); };
const obj = (v) => v && typeof v === 'object' && !Array.isArray(v) ? v : deny();
const parse = (b) => { const v = parseAssetBytes(b, 'frame.json', 'json'); return v.ok ? obj(v.value) : deny(); };
function root(d) {
    const s = lstatSync(d);
    if (!s.isDirectory() || realpathSync.native(d) !== d || s.uid !== process.getuid?.() || (s.mode & 0o777) !== 0o700)
        return deny();
}
function store(d, n, v) {
    const fd = openSync(join(d, n), 'wx', 0o600);
    try {
        writeFileSync(fd, JSON.stringify(v) + '\n');
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
    const dir = openSync(d, 'r');
    try {
        fsyncSync(dir);
    }
    finally {
        closeSync(dir);
    }
}
function decode(b) {
    if (b.at(-1) !== 10 || b.indexOf(10) !== b.length - 1)
        return deny();
    return parse(b);
}
const validId = (v) => typeof v === 'string' && /^[a-z0-9][a-z0-9_-]{0,95}$/u.test(v);
const validToken = (v) => typeof v === 'string' && /^[0-9a-f]{64}$/u.test(v);
const ops = new Set(['health', 'submit', 'report', 'status']);
/** 仅托管者可调用注册，信任对象来自进程内独立审核链，消费者接口不解析审批、脚本和路径。 */
export async function startReviewedBatchService(options) {
    const { directory, ledgerRoot, signature } = options, trust = { ...options.trust }, ttl = options.ttlMs ?? 120000;
    const batch = { ...options.batch, ...(options.batch.excluded ? { excluded: options.batch.excluded.map(x => ({ ...x })) } : {}),
        entries: options.batch.entries.map(e => ({ input: { ...e.input }, dependsOn: [...e.dependsOn], runtime: { ...e.runtime, planBytes: Buffer.from(e.runtime.planBytes),
                window: { ...e.runtime.window }, spec: { ...e.runtime.spec }, trust: { ...e.runtime.trust } } })) };
    root(directory);
    root(ledgerRoot);
    const socketPath = join(directory, 'batch.sock'), batchId = batch.batchId;
    if (Buffer.byteLength(socketPath) > 100 || readdirSync(directory).length || !Number.isSafeInteger(ttl) || ttl < 1 || ttl > 900000)
        return deny();
    const approved = prepareReviewedDispatchBatch(batch, ledgerRoot, trust), sig = Buffer.from(signature, 'base64url');
    if (sig.length !== 64 || sig.toString('base64url') !== signature ||
        !verify(null, Buffer.from(approved.signingBytesBase64, 'base64'), explicitScopePublicTrust(trust).key, sig))
        return deny();
    for (const e of batch.entries) {
        const a = assembleReviewedDispatchRun(e.input, e.runtime);
        const digest = await inspectReviewedDispatchExecutor(e.runtime.spec.mode, JSON.parse(a.planBytes.toString('utf8')).targetId);
        if (digest.executorDigest !== e.runtime.approval.executorDigest)
            return deny();
    }
    // 同一私有账本下每个批号终身只登记一次；中断或启动失败不可通过换服务目录重放。
    const registration = { batchId, reviewDigest: approved.plan.reviewDigest, pid: process.pid, registeredAtMs: Date.now() };
    store(ledgerRoot, 'registered-' + batchId + '.json', registration);
    store(directory, 'session.json', registration);
    // 只留公开核验材料，不保存可派发的运行对象、私钥或消费者凭据。
    const permits = batch.entries.map(({ runtime: r }) => ({ message: prepareSyntheticDispatchPermit(r.approval, r.planBytes, r.spec, r.trust, r.window, registration.registeredAtMs).message, signature: r.signature }));
    store(directory, 'recovery.json', { version: 1, message: approved.message, signature, permits });
    const token = randomBytes(32).toString('hex');
    let state = 'ready', pending;
    let result;
    async function execute() {
        try {
            result = await superviseReviewedDispatchBatch(batch, ledgerRoot, signature, trust, 'create');
            store(directory, 'report.json', result.report);
            store(directory, 'settled.json', { ...registration, head: result.head, reportDigest: result.reportDigest });
            state = result.interruption ? 'indeterminate' : 'completed';
        }
        catch {
            result = undefined;
            state = 'indeterminate';
        }
    }
    const connections = new Set();
    const server = createServer(socket => {
        connections.add(socket);
        socket.once('close', () => connections.delete(socket));
        socket.on('error', () => socket.destroy());
        socket.setTimeout(2500, () => socket.destroy());
        let bytes = Buffer.alloc(0), done = false;
        socket.on('data', (chunk) => {
            if (done || bytes.length + chunk.length > 2048) {
                socket.destroy();
                return;
            }
            bytes = Buffer.concat([bytes, chunk]);
            if (bytes.indexOf(10) < 0)
                return;
            done = true;
            let id = 'invalid';
            const reply = (payload) => socket.end(JSON.stringify({ version: 1, id, ...payload }) + '\n');
            try {
                const q = decode(bytes);
                if (Object.keys(q).sort().join(',') !== 'batchId,id,op,token,version' || q.version !== 1 ||
                    !validId(q.id) || !validToken(q.token) || typeof q.op !== 'string' || !ops.has(q.op) ||
                    !timingSafeEqual(Buffer.from(q.token), Buffer.from(token)) || q.batchId !== batchId)
                    return void reply({ ok: false });
                id = q.id;
                if (q.op === 'submit') {
                    if (state !== 'ready' || Date.now() >= batch.deadlineMs)
                        return void reply({ ok: false });
                    state = 'indeterminate';
                    store(directory, 'reserved.json', registration);
                    state = 'running';
                    reply({ ok: true, state, batchId });
                    pending = execute();
                    return;
                }
                if (q.op === 'report') {
                    if (!result)
                        return void reply({ ok: false });
                    reply({ ok: true, state, batchId, report: result.report, reportDigest: result.reportDigest });
                    return;
                }
                reply({ ok: true, state, batchId, ...(result ? { gate: result.gate, cases: result.report.cases.map(c => ({ caseId: c.caseId, status: c.status, runId: c.runId })) } : {}) });
            }
            catch {
                reply({ ok: false });
            }
        });
    });
    server.maxConnections = 8;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, () => { server.off('error', reject); resolve(); }); });
    try {
        chmodSync(socketPath, 0o600);
    }
    catch (e) {
        server.close();
        throw e;
    }
    let closing;
    function close() {
        if (!closing) {
            clearTimeout(timer);
            for (const s of connections)
                s.destroy();
            closing = new Promise(resolve => server.close(() => resolve())).then(() => pending);
        }
        return closing;
    }
    const timer = setTimeout(() => { void close(); }, ttl);
    server.on('error', () => { void close(); });
    return { socketPath, batchId, token, close };
}
/** 一次性提交，不因超时、断线或空响应重发。 */
export async function callReviewedBatchService(op, file, expected) {
    if (!ops.has(op))
        return deny();
    const st = lstatSync(file);
    if (!st.isFile() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0)
        return deny();
    const e = parse(loadReviewFile(file, 2048)), { socketPath, token, batchId } = e;
    if (Object.keys(e).sort().join(',') !== 'batchId,socketPath,token,version' || e.version !== 1 || typeof socketPath !== 'string' ||
        Buffer.byteLength(socketPath) > 100 || !validId(batchId) || !validToken(token))
        return deny();
    if (expected && (socketPath !== expected.socketPath || batchId !== expected.batchId))
        return deny();
    root(dirname(socketPath));
    const ss = lstatSync(socketPath);
    if (realpathSync.native(socketPath) !== socketPath || !ss.isSocket() || ss.uid !== process.getuid?.() || (ss.mode & 0o077) !== 0)
        return deny();
    const id = randomUUID();
    return new Promise((resolve, reject) => {
        const s = createConnection(socketPath), chunks = [];
        let n = 0;
        const timer = setTimeout(() => s.destroy(Error('reviewed-batch-result-unknown')), 5000);
        s.once('connect', () => s.write(JSON.stringify({ version: 1, id, op, token, batchId }) + '\n'));
        s.on('data', (b) => { n += b.length; if (n > 2 ** 20)
            s.destroy(Error('batch-response-too-large'));
        else
            chunks.push(b); });
        s.once('end', () => {
            try {
                const r = decode(Buffer.concat(chunks));
                if (r.version !== 1 || r.id !== id || r.ok !== true || r.batchId !== batchId ||
                    !['ready', 'running', 'completed', 'indeterminate'].includes(String(r.state)))
                    return deny();
                if (op === 'report') {
                    const report = validateReviewedBatchReport(r.report);
                    if (report.batchId !== batchId || encodeReviewedBatchReport(report).digest !== r.reportDigest)
                        return deny();
                    resolve({ state: r.state, batchId, report, reportDigest: r.reportDigest });
                }
                else {
                    if (r.gate === undefined && r.cases === undefined && Object.keys(r).sort().join(',') === 'batchId,id,ok,state,version') {
                        resolve({ state: r.state, batchId });
                        return;
                    }
                    if (Object.keys(r).sort().join(',') !== 'batchId,cases,gate,id,ok,state,version' || (r.gate !== 'blocked' && r.gate !== 'passed') ||
                        !Array.isArray(r.cases) || r.cases.length > 16)
                        return deny();
                    const cases = r.cases.map((v) => {
                        const c = obj(v);
                        if (Object.keys(c).sort().join(',') !== 'caseId,runId,status' || typeof c.caseId !== 'string' || !isValidAssetId('TestCase', c.caseId) ||
                            !(c.runId === null || typeof c.runId === 'string' && isValidAssetId('TestRun', c.runId)) ||
                            !['Passed', 'Failed', 'Blocked', 'Skipped', 'Not Run', 'Error', 'Flaky'].includes(String(c.status)))
                            return deny();
                        return { caseId: c.caseId, runId: c.runId, status: c.status };
                    });
                    resolve({ state: r.state, batchId, gate: r.gate, cases });
                }
            }
            catch (e) {
                reject(e instanceof Error ? e : Error('reviewed-batch-result-unknown'));
            }
        });
        s.once('error', reject);
        s.once('close', () => { clearTimeout(timer); reject(Error('reviewed-batch-result-unknown')); });
    });
}
