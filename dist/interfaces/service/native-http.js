import { createHash, verify } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { prepareIndependentWorkflow, runIndependentWorkflow } from '../../adapters/http-api/independent-workflow.js';
import { readRegisteredDefensiveCache, defensiveCacheOperation } from '../../adapters/http-api/defensive-cache-runtime.js';
import { createIndependentReadTransport } from '../../adapters/http-api/independent-read.js';
import { RunStore } from '../../adapters/fs-run-store/store.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { canonicalJson, createAssetId, indexAssets, isValidAssetId } from '../../core/assets/index.js';
import { readNativeApiClosure } from './native-api-readback.js';
const reject = () => { throw Error('native-http-rejected'); };
const hash = (v) => 'sha256:' + createHash('sha256').update(v).digest('hex');
const bytes = (x) => Buffer.from(canonicalJson(x) + '\n');
const actor = { type: 'program', id: 'ai-testops' };
function snapshot(target) {
    const fields = Object.keys(target).sort().join(',');
    const ca = target.caPem === undefined ? '' : 'caPem,';
    if (target.kind === 'independent-api' && fields === ca + 'catalogBytes,kind,origin,planBytes' &&
        target.catalogBytes instanceof Uint8Array && target.planBytes instanceof Uint8Array &&
        target.catalogBytes.length <= 32768 && target.planBytes.length <= 32768) {
        return { ...target, catalogBytes: Buffer.from(target.catalogBytes), planBytes: Buffer.from(target.planBytes) };
    }
    if (target.kind === 'defensive-cache' && fields === ca + 'kind,origin')
        return { ...target };
    return reject();
}
function inspect(s, t, target) {
    // 不创建被测服务；端点由受信宿主单独配置并由两份签署绑定。
    const transport = { origin: target.origin, ...(target.caPem === undefined ? {} : { caPem: target.caPem }) };
    const cache = target.kind === 'defensive-cache';
    createIndependentReadTransport({ ...transport, operations: [defensiveCacheOperation], maxRequests: 1, maxBytes: 1024, timeoutMs: 5000 });
    const catalog = cache
        ? { id: 'cache-policy', stepIds: ['check-cache'], stepExpectations: [{ id: 'check-cache', assertions: 2 }], maxRequests: 1 }
        : prepareIndependentWorkflow(target.catalogBytes, target.planBytes);
    const steps = catalog.stepIds;
    const engine = cache ? 'defensive-cache-v1' : 'independent-api-v1';
    const label = cache ? 'defensive-cache-policy' : 'independent-api-' + catalog.id;
    if (!steps.length || new Set(steps).size !== steps.length || bytes({ version: 1, runId: s.runId, requestCount: catalog.maxRequests, steps: steps.map(step => ({ step, status: 'Blocked', assertions: 999999, passedAssertions: 999999 })) }).length > 2048)
        reject();
    const names = ['caseId', 'gateId', 'runId', 'assetsDirectory', 'runsDirectory', 'ledgerDirectory', 'notBefore', 'notAfter', 'nonce'];
    if (Object.keys(s).length !== names.length || !names.every(k => Object.hasOwn(s, k) && typeof s[k] === 'string'))
        reject();
    const directories = [s.assetsDirectory, s.runsDirectory, s.ledgerDirectory];
    for (const p of directories) {
        const f = lstatSync(p);
        if (realpathSync.native(p) !== p || !f.isDirectory() || f.uid !== process.getuid?.() || (f.mode & 0o777) !== 0o700 ||
            directories.some(q => q !== p && p.startsWith(q + sep)))
            reject();
    }
    if (new Set(directories).size !== 3 || !isValidAssetId('TestRun', s.runId) ||
        !/^[a-zA-Z0-9_-]{16,80}$/.test(s.nonce) || ![t.runReviewer, t.evidenceReviewer].every(x => /^[a-zA-Z0-9_-]{1,80}$/.test(x)) || t.runReviewer === t.evidenceReviewer)
        reject();
    const keys = [t.runKey, t.evidenceKey].map(k => k.type === 'public' && k.asymmetricKeyType === 'ed25519' ? hash(k.export({ format: 'der', type: 'spki' })) : reject());
    const duration = Date.parse(s.notAfter) - Date.parse(s.notBefore);
    if (keys[0] === keys[1] || !Number.isFinite(duration) || duration <= 0 || duration > 300000 ||
        ![s.notBefore, s.notAfter].every(v => new Date(v).toISOString() === v))
        reject();
    const scan = scanAssetPath(s.assetsDirectory), idx = indexAssets(scan);
    if (scan.mode !== 'collection' || scan.issues.length || !idx.report.ok)
        reject();
    const get = (kind, id, version) => {
        const all = idx.documents.filter(x => x.kind === kind && x.document.id === id && 'version' in x.document && (version === undefined || x.document.version === version));
        const h = all[0];
        if (all.length !== 1 || !h?.digest || !('version' in h.document) || !('review' in h.document) || h.document.review.status !== 'approved' || h.document.review.approval?.by.type !== 'human')
            return reject();
        const row = scan.entries.find(x => x.path === h.file);
        if (!row)
            return reject();
        const raw = Buffer.from(row.bytes);
        if (!raw.equals(Buffer.from(raw.toString('utf8'))))
            return reject();
        return { ref: { id, version: h.document.version, digest: h.digest }, doc: h.document, raw, leaf: id + '@' + h.document.version + extname(h.file) };
    };
    const test = get('TestCase', s.caseId), gate = get('QualityGatePolicy', s.gateId);
    if (test.doc.kind !== 'TestCase' || test.doc.testType !== 'api' || !test.doc.labels?.includes(label) || canonicalJson(test.doc.steps.map(x => x.id)) !== canonicalJson(steps) ||
        gate.doc.kind !== 'QualityGatePolicy' || !gate.doc.rules.some(r => r.type === 'cases-passed' && r.level === 'blocking' && !r.params.labels && !r.params.priorities) ||
        !gate.doc.rules.some(r => r.type === 'required-evidence' && r.level === 'blocking' && !r.params.statuses && r.params.testTypes.includes('api') && r.params.evidenceTypes.includes('other')))
        return reject();
    if (cache && (test.doc.kind !== 'TestCase' || !test.doc.links?.some(l => l.system === 'defensive-control' && l.key === 'cache.no-store')))
        return reject();
    const reviewers = new Set([t.runReviewer, t.evidenceReviewer]);
    if (!test.doc.covers.length || [test.doc, gate.doc].some(d => reviewers.has(d.review.approval?.by.id ?? '')))
        return reject();
    const criteria = test.doc.covers.map(x => get('AcceptanceCriterion', x.id, x.version)), reqs = criteria.map(c => c.doc.kind === 'AcceptanceCriterion' ? get('Requirement', c.doc.requirement.id, c.doc.requirement.version) : reject());
    const files = [...new Map([test, gate, ...criteria, ...reqs].map(x => [x.leaf, x])).values()];
    const components = ['./native-http', './native-api-readback', './native-http-local-host', '../../adapters/http-api/independent-read',
        '../../core/assets/parse', '../../adapters/fs-run-store/store', '../../core/assessment/model',
        ...(cache ? ['../../adapters/http-api/defensive-cache-runtime', '../../core/defensive-review/cache-policy'] :
            ['../../adapters/http-api/independent-workflow', '../../core/generation/bound-read-workflow'])];
    const build = components.map(p => [p, hash(readFileSync(new URL(p + (import.meta.url.endsWith('.ts') ? '.ts' : '.js'), import.meta.url)))]);
    const payload = { version: engine, operation: cache ? defensiveCacheOperation : {
            catalogDigest: hash(target.catalogBytes), planDigest: hash(target.planBytes)
        }, steps: catalog.stepExpectations,
        scope: s, identities: [t.runReviewer, t.evidenceReviewer], keys, build, assets: files.map(x => [x.ref, hash(x.raw)]),
        transport: { kind: 'independent-host-owned-loopback', origin: target.origin, caDigest: target.caPem === undefined ? null : hash(target.caPem),
            maxRequests: catalog.maxRequests, timeoutMs: 5000 }, evidence: { allow: ['step-assertion-counts', 'request-count'], maxItems: 1, maxBytes: 2048, rawBodies: false } };
    return { catalog, engine, label, test, gate, criteria, reqs, files, run: bytes({ purpose: engine + ':execute', payload }),
        evidence: bytes({ purpose: engine + ':collect', payload }) };
}
/** 预检只冻结待签字节，不发起 HTTP、写入记录或消费许可。 */
export function prepareNativeHttp(s, t, target) {
    const { run, evidence, catalog, engine } = inspect(s, t, snapshot(target));
    return { run, evidence, catalog, engine };
}
function validated(s, t, sig, target) {
    const x = inspect(s, t, target), end = Date.parse(s.notAfter);
    if (!['run', 'evidence'].every(k => typeof sig[k] === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(sig[k]) && verify(null, x[k], k === 'run' ? t.runKey : t.evidenceKey, Buffer.from(sig[k], 'base64'))) ||
        Date.now() < Date.parse(s.notBefore) || Date.now() >= end)
        return reject();
    return x;
}
export function verifyNativeHttp(s, t, sig, target) {
    validated(s, t, sig, snapshot(target));
    return true;
}
/** 后续适配共享一次许可、原生运行、证据和门禁；既有 V1 runner 保留原字节。 */
export async function executeNativeHttp(scope, t, sig, target) {
    const input = snapshot(target), s = { ...scope }, signatures = { ...sig }, x = validated(s, t, signatures, input), end = Date.parse(s.notAfter);
    const fd = openSync(join(s.ledgerDirectory, x.engine + '-' + s.nonce + '.used'), 'wx', 0o600);
    try {
        writeFileSync(fd, bytes({ runId: s.runId, run: hash(x.run), evidence: hash(x.evidence) }));
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
    const parent = openSync(s.ledgerDirectory, 'r');
    try {
        fsyncSync(parent);
    }
    finally {
        closeSync(parent);
    }
    const store = RunStore.create(s.runsDirectory, s.runId), dir = store.dir, runId = s.runId, startedAt = new Date().toISOString(), name = runId + '.json';
    const run = { schemaVersion: 1, kind: 'TestRun', id: runId, purpose: 'formal', state: 'running', title: input.kind === 'defensive-cache' ? '合成防御控制：禁止缓存' : '独立服务只读 API', createdAt: startedAt, startedAt,
        recordedBy: actor, trigger: { type: 'manual', by: actor }, environment: { id: 'synthetic-loopback' }, configurations: [{ id: 'api' }], plan: [{ testCase: x.test.ref, configurations: ['api'] }],
        baseline: { qualityGatePolicy: x.gate.ref, requirements: [...new Map(x.reqs.map(r => [r.leaf, r.ref])).values()], acceptanceCriteria: x.criteria.map(r => r.ref) },
        execution: { engine: { name: x.engine, version: '1' }, timeoutMs: 5000, retries: 0 }, labels: ['synthetic-loopback', x.label] };
    store.writeNew(name, bytes(run).toString());
    try {
        for (const f of x.files)
            store.writeNew('snapshot/' + f.leaf, f.raw.toString());
        store.writeNew('approval-binding.txt', bytes({ run: x.run.toString(), evidence: x.evidence.toString(), signatures }).toString());
        if (Date.now() >= end)
            return reject();
        const timeoutMs = Math.min(5000, end - Date.now());
        if (timeoutMs < 1)
            return reject();
        const signal = AbortSignal.timeout(timeoutMs);
        const transport = { origin: input.origin, ...(input.caPem === undefined ? {} : { caPem: input.caPem }), signal, timeoutMs };
        const observed = await (input.kind === 'independent-api'
            ? runIndependentWorkflow(input.catalogBytes, input.planBytes, transport)
            : readRegisteredDefensiveCache(input.origin, transport).then(check => {
                if (check.status === 'Blocked' || check.httpStatus === null)
                    return reject();
                return { requests: 1, results: [{ step: 'check-cache', status: check.status, assertions: 2,
                            passedAssertions: check.assertions.filter(a => a.status === 'Passed').length }] };
            }));
        signal.throwIfAborted();
        if (Date.now() >= end || observed.requests < 1 || observed.requests > x.catalog.maxRequests ||
            observed.results.some((r, i) => r.status === 'Error' || r.step !== x.catalog.stepIds[i] || r.assertions !== x.catalog.stepExpectations[i]?.assertions) ||
            observed.results.length !== x.catalog.stepIds.length)
            return reject();
        const finishedAt = new Date().toISOString(), id = createAssetId('ExecutionRecord'), eid = createAssetId('Evidence');
        const status = observed.results.some(r => r.status === 'Failed') ? 'Failed' : observed.results.every(r => r.status === 'Passed') ? 'Passed' : 'Blocked';
        const raw = bytes({ version: 1, runId, requestCount: observed.requests, steps: observed.results.map(({ step, status, assertions, passedAssertions }) => ({ step, status, assertions, passedAssertions })) });
        if (raw.length > 2048)
            return reject();
        const location = { path: 'artifacts/' + id + '/a1/observation.json' };
        const ev = { schemaVersion: 1, kind: 'Evidence', id: eid, run: { id: runId }, execution: { id }, attempt: 1, type: 'other', nature: 'raw', description: '合成只读 HTTP 逐步断言数量和结果', createdAt: finishedAt, recordedBy: actor, location, size: raw.length, digest: hash(raw), mediaType: 'application/json', classification: 'internal', redaction: { status: 'not-required' } };
        const file = 'staging/observation.json';
        store.writeNew(file, raw.toString());
        try {
            const stored = store.storeEvidence({ ...ev, source: { kind: 'file', path: join(dir, file) } }, join(dir, 'staging'), b => b.equals(raw));
            if (!('digest' in stored) || stored.digest !== hash(raw))
                return reject();
            store.writeNew('evidence/' + eid + '.json', bytes(stored).toString());
        }
        finally {
            store.remove('staging');
        }
        const record = { schemaVersion: 1, kind: 'ExecutionRecord', id, run: { id: runId }, testCase: x.test.ref, configuration: 'api', status, executedBy: actor, recordedAt: finishedAt, startedAt, finishedAt,
            attempts: [{ number: 1, status, startedAt, finishedAt, steps: observed.results.map(r => ({ id: r.step, caseStep: r.step, title: r.step, status: r.status, ...(r.status === 'Blocked' ? {} : { assertions: [{ id: 'approved-assertions', description: '已满足的审核断言数', expected: String(r.assertions), actual: String(r.passedAssertions), passed: r.status === 'Passed' }] }) })) }] };
        store.writeNew('executions/' + id + '.json', bytes(record).toString());
        store.replace(name, bytes({ ...run, state: 'completed', finishedAt }).toString());
        const { assessment } = readNativeApiClosure(dir, runId, s.caseId, x.catalog);
        if (status !== 'Passed' && assessment.gate.outcome === 'passed')
            return reject();
        return { status: 'completed', runId, dir, gate: assessment.gate.outcome };
    }
    catch {
        store.replace(name, bytes({ ...run, state: 'aborted', finishedAt: new Date().toISOString(), abortReason: { category: 'engine-error', message: '原生 API 记录未完成，不自动重放' } }).toString());
        return { status: 'aborted', runId, dir, gate: 'blocked' };
    }
}
