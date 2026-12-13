import { createHash, verify } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { prepareRegisteredCatalog, runRegisteredCatalogHttp } from '../../adapters/http-api/registered-catalog-http.js';
import { RunStore } from '../../adapters/fs-run-store/store.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assess } from '../../core/assessment/model.js';
import { canonicalJson, createAssetId, indexAssets, isValidAssetId } from '../../core/assets/index.js';
const reject = () => { throw Error('native-catalog-api-rejected'); };
const hash = (v) => 'sha256:' + createHash('sha256').update(v).digest('hex');
const bytes = (x) => Buffer.from(canonicalJson(x) + '\n');
const actor = { type: 'program', id: 'ai-testops' };
function inspect(s, t, catalogBytes) {
    const catalog = prepareRegisteredCatalog(catalogBytes), steps = catalog.stepIds;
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
    if (keys[0] === keys[1] || !Number.isFinite(duration) || duration <= 0 || duration > 300000)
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
    if (test.doc.kind !== 'TestCase' || test.doc.testType !== 'api' || !test.doc.labels?.includes('registered-api-' + catalog.id) || canonicalJson(test.doc.steps.map(x => x.id)) !== canonicalJson(steps) ||
        gate.doc.kind !== 'QualityGatePolicy' || !gate.doc.rules.some(r => r.type === 'cases-passed' && r.level === 'blocking' && !r.params.labels && !r.params.priorities) ||
        !gate.doc.rules.some(r => r.type === 'required-evidence' && r.level === 'blocking' && !r.params.statuses && r.params.testTypes.includes('api') && r.params.evidenceTypes.includes('other')))
        return reject();
    const reviewers = new Set([t.runReviewer, t.evidenceReviewer]);
    if (!test.doc.covers.length || [test.doc, gate.doc].some(d => reviewers.has(d.review.approval?.by.id ?? '')))
        return reject();
    const criteria = test.doc.covers.map(x => get('AcceptanceCriterion', x.id, x.version)), reqs = criteria.map(c => c.doc.kind === 'AcceptanceCriterion' ? get('Requirement', c.doc.requirement.id, c.doc.requirement.version) : reject());
    const files = [...new Map([test, gate, ...criteria, ...reqs].map(x => [x.leaf, x])).values()];
    const build = ['./native-catalog-api', '../../adapters/http-api/registered-catalog-http', '../../core/generation/bound-read-workflow', '../../core/generation/registered-fixture-read', '../../core/assets/parse', '../../adapters/fs-run-store/store'].map(p => hash(readFileSync(new URL(p + (import.meta.url.endsWith('.ts') ? '.ts' : '.js'), import.meta.url))));
    const payload = { version: 'registered-catalog-api-v1', catalog: { id: catalog.id, digest: hash(catalogBytes), steps }, scope: s, identities: [t.runReviewer, t.evidenceReviewer], keys, build, assets: files.map(x => [x.ref, hash(x.raw)]),
        transport: { kind: 'owned-ephemeral-loopback', method: 'GET', maxRequests: catalog.maxRequests, timeoutMs: 5000 }, evidence: { allow: ['step-assertion-counts', 'request-count'], maxItems: 1, maxBytes: 2048, rawBodies: false } };
    return { catalog, test, gate, criteria, reqs, files, run: bytes({ purpose: 'execute', payload }), evidence: bytes({ purpose: 'collect', payload }) };
}
/** 宿主预检只生成待签字节；不启动服务、不消费许可、不写入资产。 */
export function prepareNativeCatalogApi(s, t, catalogBytes) { const { run, evidence } = inspect(s, t, Buffer.from(catalogBytes)); return { run, evidence }; }
function validated(s, t, sig, catalogBytes) {
    const x = inspect(s, t, catalogBytes), end = Date.parse(s.notAfter);
    if (!['run', 'evidence'].every(k => typeof sig[k] === 'string' && /^[A-Za-z0-9+/]{86}==$/.test(sig[k]) && verify(null, x[k], k === 'run' ? t.runKey : t.evidenceKey, Buffer.from(sig[k], 'base64'))) ||
        Date.now() < Date.parse(s.notBefore) || Date.now() >= end)
        return reject();
    return x;
}
export function verifyNativeCatalogApi(s, t, sig, catalogBytes) { validated(s, t, sig, Buffer.from(catalogBytes)); return true; }
export async function executeNativeCatalogApi(scope, t, sig, catalogBytes) {
    const input = Buffer.from(catalogBytes), s = { ...scope }, x = validated(s, t, sig, input), end = Date.parse(s.notAfter);
    const fd = openSync(join(s.ledgerDirectory, 'registered-catalog-api-' + s.nonce + '.used'), 'wx', 0o600);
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
    const run = { schemaVersion: 1, kind: 'TestRun', id: runId, purpose: 'formal', state: 'running', title: '固定回环合成只读 API', createdAt: startedAt, startedAt,
        recordedBy: actor, trigger: { type: 'manual', by: actor }, environment: { id: 'synthetic-loopback' }, configurations: [{ id: 'api' }], plan: [{ testCase: x.test.ref, configurations: ['api'] }],
        baseline: { qualityGatePolicy: x.gate.ref, requirements: [...new Map(x.reqs.map(r => [r.leaf, r.ref])).values()], acceptanceCriteria: x.criteria.map(r => r.ref) },
        execution: { engine: { name: 'registered-catalog-api', version: '1' }, timeoutMs: 5000, retries: 0 }, labels: ['synthetic-loopback', 'registered-api-' + x.catalog.id] };
    store.writeNew(name, bytes(run).toString());
    try {
        for (const f of x.files)
            store.writeNew('snapshot/' + f.leaf, f.raw.toString());
        store.writeNew('approval-binding.txt', bytes({ run: x.run.toString(), evidence: x.evidence.toString(), signatures: sig }).toString());
        if (Date.now() >= end)
            return reject();
        const observed = await runRegisteredCatalogHttp(input, AbortSignal.timeout(Math.max(1, Math.min(5000, end - Date.now()))));
        if (!observed.serviceClosed || observed.actualRequests !== observed.requests || observed.actualRequests > x.catalog.maxRequests || canonicalJson(observed.results.map(r => r.step)) !== canonicalJson(x.catalog.stepIds))
            return reject();
        const finishedAt = new Date().toISOString(), id = createAssetId('ExecutionRecord'), eid = createAssetId('Evidence');
        const status = observed.results.some(r => r.status === 'Error') ? 'Error' : observed.results.some(r => r.status === 'Failed') ? 'Failed' : observed.results.every(r => r.status === 'Passed') ? 'Passed' : 'Blocked';
        const raw = bytes({ version: 1, runId, requestCount: observed.actualRequests, steps: observed.results.map(({ step, status, assertions, passedAssertions }) => ({ step, status, assertions, passedAssertions })) });
        if (raw.length > 2048)
            return reject();
        const location = { path: 'artifacts/' + id + '/a1/observation.json' };
        const ev = { schemaVersion: 1, kind: 'Evidence', id: eid, run: { id: runId }, execution: { id }, attempt: 1, type: 'other', nature: 'raw', description: '固定合成 API 逐步断言数量和结果', createdAt: finishedAt, recordedBy: actor, location, size: raw.length, digest: hash(raw), mediaType: 'application/json', classification: 'internal', redaction: { status: 'not-required' } };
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
        const assessment = assess(scanAssetPath(dir));
        if (!assessment.valid || (status !== 'Passed' && assessment.gate.outcome === 'passed'))
            return reject();
        return { status: 'completed', runId, dir, gate: assessment.gate.outcome };
    }
    catch {
        store.replace(name, bytes({ ...run, state: 'aborted', finishedAt: new Date().toISOString(), abortReason: { category: 'engine-error', message: '原生 API 记录未完成，不自动重放' } }).toString());
        return { status: 'aborted', runId, dir, gate: 'blocked' };
    }
}
