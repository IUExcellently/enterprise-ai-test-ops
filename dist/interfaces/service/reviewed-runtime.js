import { randomBytes, timingSafeEqual, verify } from 'node:crypto';
import { chmodSync, closeSync, fsyncSync, lstatSync, openSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { prepareSyntheticDispatchPermit } from '../../adapters/playwright/reviewed-dispatch.js';
import { explicitScopePublicTrust } from '../../core/project-scope-review/detached.js';
import { assembleReviewedDispatchRun, runReviewedDispatchInStore } from '../cli/reviewed-dispatch-run.js';
import { readReviewedDispatchClosure } from '../cli/reviewed-dispatch-closure.js';
const idOk = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,96}$/u.test(v);
const deny = () => { throw Error('reviewed-runtime-denied'); };
function persist(directory, name, data) {
    const fd = openSync(join(directory, name), 'wx', 0o600);
    try {
        writeFileSync(fd, JSON.stringify(data) + '\n');
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
    const parent = openSync(directory, 'r');
    try {
        fsyncSync(parent);
    }
    finally {
        closeSync(parent);
    }
}
/** 固定扁平协议：限制别名、重复字段和类型，不接受扩展参数。 */
export function parseReviewedRuntimeFrame(raw) {
    if (Buffer.byteLength(raw) > 2048 || raw.includes('\\') || raw.indexOf('\n') !== raw.length - 1 || !raw.endsWith('\n'))
        return deny();
    const q = JSON.parse(raw);
    if (!q || typeof q !== 'object' || Array.isArray(q) || Object.keys(q).length !== [...raw.matchAll(/"[^"]*"\s*:/gu)].length ||
        !('version' in q) || q.version !== 1 || !('op' in q) || (q.op !== 'health' && q.op !== 'submit' && q.op !== 'status') ||
        !('id' in q) || !idOk(q.id) || !('token' in q) || typeof q.token !== 'string' || !/^[0-9a-f]{64}$/u.test(q.token) ||
        Object.keys(q).sort().join(' ') !== (q.op === 'health' ? 'id op token version' : 'id op taskId token version'))
        return deny();
    if (q.op === 'health')
        return { id: q.id, token: q.token, op: q.op };
    if (!('taskId' in q) || !idOk(q.taskId))
        return deny();
    return { id: q.id, token: q.token, op: q.op, taskId: q.taskId };
}
/** 只可由预先持有独立审批的托管方以前台方式启动。同 UID 私有套接字不是系统级信任隔离。 */
export async function startReviewedRuntimeService(options) {
    const { directory, taskId } = options, input = { ...options.input }, r = options.runtime;
    const runtime = { ...r, planBytes: Buffer.from(r.planBytes), trust: { ...r.trust }, spec: { ...r.spec }, window: { ...r.window } };
    const ttl = options.ttlMs ?? 120_000;
    const a = assembleReviewedDispatchRun(input, runtime), { approval, spec, window, trust } = runtime;
    if (spec.contextDigest !== a.contextDigest || spec.evidencePolicyDigest !== a.evidencePolicyDigest)
        return deny();
    const permit = prepareSyntheticDispatchPermit(approval, runtime.planBytes, spec, trust, window, Date.now()), sig = Buffer.from(runtime.signature, 'base64url');
    if (sig.length !== 64 || sig.toString('base64url') !== runtime.signature || !verify(null, Buffer.from(permit.signingBytesBase64, 'base64'), explicitScopePublicTrust(trust).key, sig))
        return deny();
    const identity = { taskId, runId: spec.runId, approvalDigest: approval.approvalDigest };
    return startRegisteredLocalRuntime({ directory, taskId, ttlMs: ttl, identity, expiresAtMs: window.expiresAtMs, execute: async () => {
            const result = await runReviewedDispatchInStore(input, runtime);
            const closure = readReviewedDispatchClosure(input.runsDirectory, { ...identity, casePin: a.test.pin, gatePin: a.gate.pin, assertions: a.plan.assertions,
                planDigest: approval.planDigest, executorDigest: approval.executorDigest, stageEApprovalDigest: approval.approvalDigest, contextDigest: a.contextDigest, window });
            const status = result.record.status, gate = closure.gate;
            if (!result.assessment.valid || !((status === 'Passed' && gate === 'passed' && closure.outcome === 'passed') || (status === 'Failed' && gate === 'blocked' && closure.outcome === 'failed')))
                return deny();
            return { state: 'completed', runId: result.runId, status, gate };
        } });
}
/** 私有托管基础设施：调用方先核验审批；消费者只可提交预登记任务，永远不能配置此处理器。 */
export async function startRegisteredLocalRuntime(options) {
    const { directory, taskId, expiresAtMs, ttlMs: ttl, execute: run } = options, identity = { ...options.identity };
    const socketPath = join(directory, 'runtime.sock'), st = lstatSync(directory);
    if (!process.getuid || !st.isDirectory() || st.uid !== process.getuid() || (st.mode & 0o777) !== 0o700 || realpathSync(directory) !== directory ||
        Buffer.byteLength(socketPath) > 100 || !idOk(taskId) || !Number.isSafeInteger(ttl) || ttl < 1 || ttl > 900_000 ||
        !Number.isFinite(expiresAtMs) || expiresAtMs <= Date.now() || readdirSync(directory).length || taskId !== identity.taskId)
        return deny();
    const token = randomBytes(32).toString('hex');
    persist(directory, 'session.json', identity);
    let data = { state: 'ready' }, pending, stopping = false, closing;
    const connections = new Set();
    async function execute() {
        try {
            const settled = await run();
            if (settled.state !== 'completed' || settled.runId !== identity.runId ||
                !((settled.status === 'Passed' && settled.gate === 'passed') || (settled.status === 'Failed' && settled.gate === 'blocked')))
                return deny();
            persist(directory, 'settled.json', settled);
            data = settled;
        }
        catch {
            data = { state: 'indeterminate' };
        }
    }
    const server = createServer(socket => {
        connections.add(socket);
        socket.on('close', () => connections.delete(socket));
        socket.on('error', () => socket.destroy());
        socket.setTimeout(2500, () => socket.destroy());
        let bytes = Buffer.alloc(0), done = false;
        socket.on('data', (chunk) => {
            if (done || stopping) {
                socket.destroy();
                return;
            }
            let id = 'invalid';
            const reply = (body) => { done = true; socket.end(JSON.stringify({ version: 1, id, ...body }) + '\n'); };
            if (bytes.length + chunk.length > 2048) {
                reply({ ok: false, error: 'invalid' });
                return;
            }
            bytes = Buffer.concat([bytes, chunk]);
            const newline = bytes.indexOf(10);
            if (newline < 0)
                return;
            try {
                if (newline !== bytes.length - 1)
                    throw Error();
                const q = parseReviewedRuntimeFrame(bytes.toString('utf8'));
                id = q.id;
                if (!timingSafeEqual(Buffer.from(token), Buffer.from(q.token)) || (q.op !== 'health' && q.taskId !== taskId)) {
                    reply({ ok: false, error: 'denied' });
                    return;
                }
                if (q.op === 'submit') {
                    if (data.state !== 'ready') {
                        reply({ ok: false, error: 'spent' });
                        return;
                    }
                    if (Date.now() >= expiresAtMs) {
                        reply({ ok: false, error: 'unavailable' });
                        return;
                    }
                    try {
                        persist(directory, 'reserved.json', identity);
                    }
                    catch {
                        data = { state: 'indeterminate' };
                        reply({ ok: false, error: 'unavailable' });
                        return;
                    }
                    data = { state: 'running' };
                    reply({ ok: true, data });
                    pending = execute();
                    return;
                }
                reply({ ok: true, data });
            }
            catch {
                reply({ ok: false, error: 'invalid' });
            }
        });
    });
    server.maxConnections = 8;
    await new Promise((resolve, reject) => { server.once('error', reject); server.listen(socketPath, () => { server.off('error', reject); resolve(); }); });
    try {
        chmodSync(socketPath, 0o600);
    }
    catch (err) {
        server.close();
        throw err;
    }
    function close() {
        if (closing)
            return closing;
        stopping = true;
        clearTimeout(timer);
        for (const socket of connections)
            socket.destroy();
        closing = new Promise(resolve => server.close(() => resolve())).then(() => pending);
        return closing;
    }
    const timer = setTimeout(() => { void close(); }, ttl);
    server.on('error', () => { void close(); });
    return { socketPath, token, taskId, close };
}
