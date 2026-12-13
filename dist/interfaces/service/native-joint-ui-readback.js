import { createHash } from 'node:crypto';
import { lstatSync, opendirSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { strictStageHasUnexpected } from '../../adapters/fs-run-store/strict-stage.js';
import { canonicalJson, indexAssets, isValidAssetId, parseAssetBytes } from '../../core/assets/index.js';
import { assess } from '../../core/assessment/model.js';
import { previewFormalUiRecord } from '../../core/ui-reference/formal-record-preview.js';
import { loadReviewFile } from '../cli/review-bundle.js';
import { assembleFormalUiArtifacts } from './formal-ui-store.js';
import { verifyFormalUiSignatures, verifyHistoricalFormalUiSignatures } from './formal-ui-permit.js';
const deny = () => { throw Error('joint-ui-readback-denied'); };
const sha = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const same = (a, b) => canonicalJson(a) === canonicalJson(b);
function assertPrivateDirectory(path) {
    const d = lstatSync(path);
    if (!d.isDirectory() || d.uid !== process.getuid?.() || (d.mode & 0o077) !== 0 || realpathSync.native(path) !== path)
        return deny();
}
function oneNativeFile(dir, kind) {
    assertPrivateDirectory(dir);
    const opened = opendirSync(dir);
    try {
        const e = opened.readSync();
        if (!e?.isFile() || !e.name.endsWith('.json') || opened.readSync() !== null)
            return deny();
        const id = e.name.slice(0, -5);
        if (!isValidAssetId(kind, id))
            return deny();
        return { id, path: join(dir, e.name) };
    }
    finally {
        opened.closeSync();
    }
}
/** 先核对原生、私有目录的有限结构，不读取或哈希未授权附件的内容。 */
function completedUiFiles(dir, runId, snapshots) {
    assertPrivateDirectory(dir);
    const manifest = join(dir, runId + '.json'), plan = join(dir, 'approved-ui-plan.txt');
    const run = parseAssetBytes(loadReviewFile(manifest, 65536), 'run.json', 'json');
    if (!run.ok || !run.value || typeof run.value !== 'object' || !('state' in run.value) || run.value.state !== 'completed')
        return deny();
    const execution = oneNativeFile(join(dir, 'executions'), 'ExecutionRecord'), evidence = oneNativeFile(join(dir, 'evidence'), 'Evidence');
    const artifact = join(dir, 'artifacts', execution.id, 'a1', 'ui-metrics.json');
    const allowed = new Set([manifest, plan, execution.path, evidence.path, artifact, ...snapshots.map(x => join(dir, 'snapshot', x.leaf))]);
    if (strictStageHasUnexpected(dir, allowed))
        return deny();
    for (const f of allowed) {
        const st = lstatSync(f);
        if (!st.isFile() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 ||
            realpathSync.native(f) !== f || st.size > (f === artifact ? 32768 : 65536))
            return deny();
    }
    return { allowed, artifact, plan, executionId: execution.id, evidenceId: evidence.id };
}
/** 联合许可同时固定独立运行及采证签署原文与签名；审核公钥随原文摘要一起绑定。 */
function uiPermitDigest(signed, signatures) {
    return sha(canonicalJson({ run: sha(signed.run), evidence: sha(signed.evidence), signatures }));
}
export function jointUiPermitDigest(args) {
    return uiPermitDigest(verifyFormalUiSignatures(...args), args[3]);
}
/** 不读取任意外部目标；回读固定原生仓，按签署原文和数值逐项重建执行及门禁。 */
export function readJointUiNative(m, args, uiRuns, pinned, window) {
    const [input, s] = args, c = m.cases[1], data = verifyHistoricalFormalUiSignatures(...args), a = assembleFormalUiArtifacts(input, s), p = a.plan;
    if (uiPermitDigest(data, args[3]) !== pinned || s.runsDirectory !== uiRuns || s.runId !== c.runId || s.batchId !== m.batchId ||
        s.buildDigest !== p.pins.targetDigest || s.buildDigest !== m.context.buildDigest || s.assetsDigest !== a.assetsDigest || a.test.ref.digest !== c.assetDigest || s.project !== m.context.project || s.application !== m.context.application ||
        p.caseId !== c.caseId || p.caseVersion !== c.caseVersion || p.pins.planDigest !== c.planDigest ||
        !same(c.requiredAssertions, p.assertions.map(x => x.id)))
        return deny();
    const dir = join(uiRuns, c.runId);
    try {
        if (realpathSync(dir) !== dir || !lstatSync(dir).isDirectory())
            return deny();
    }
    catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return null;
        throw e;
    }
    const marker = join(s.ledgerDirectory, 'ui-' + s.runId + '.used'), st = lstatSync(marker);
    if (realpathSync(marker) !== marker || st.uid !== process.getuid?.() || !st.isFile() || (st.mode & 0o077) !== 0 || st.nlink !== 1)
        return deny();
    const used = parseAssetBytes(loadReviewFile(marker, 2048), 'used.json', 'json');
    if (!used.ok || !used.value || typeof used.value !== 'object')
        return deny();
    const mark = used.value, t = Date.parse(String(mark.startedAt));
    if (!Number.isFinite(t) || t < Date.parse(s.notBefore) || t >= Date.parse(s.notAfter) || !same(mark, { runId: s.runId, nonce: s.nonce, runDigest: sha(data.run), evidenceDigest: sha(data.evidence), startedAt: mark.startedAt }))
        return deny();
    const files = completedUiFiles(dir, s.runId, a.snapshots);
    const scan = scanAssetPath(dir), idx = indexAssets(scan);
    if (!idx.report.ok || scan.issues.length)
        return deny();
    const only = (kind) => { const hits = idx.documents.filter(d => d.kind === kind); return hits.length === 1 ? hits[0].document : undefined; };
    const run = only('TestRun'), ev = only('Evidence'), rec = only('ExecutionRecord');
    if (run?.kind !== 'TestRun' || run.state !== 'completed' || run.purpose !== 'formal' || run.id !== s.runId || run.environment.id !== 'trusted-synthetic' ||
        !same(run.plan, [{ testCase: a.test.ref, configurations: [p.viewport] }]) || !same(run.baseline?.qualityGatePolicy, a.gate.ref) || !run.labels?.includes('formal-ui-numeric') ||
        ev?.kind !== 'Evidence' || rec?.kind !== 'ExecutionRecord' || rec.id !== files.executionId || ev.id !== files.evidenceId || ev.run.id !== s.runId || ev.execution?.id !== rec.id || ev.attempt !== 1 || ev.type !== 'other' || ev.nature !== 'raw' ||
        ev.description !== '受信合成 UI 数值观测' || ev.classification !== 'internal' || ev.mediaType !== 'application/json' || rec.run.id !== s.runId || !rec.startedAt || !rec.finishedAt ||
        Date.parse(rec.startedAt) < t || Date.parse(rec.startedAt) < window.notBefore || Date.parse(rec.finishedAt) > Math.min(Date.parse(s.notAfter), window.expiresAt) ||
        ev.location.path !== 'artifacts/' + rec.id + '/a1/ui-metrics.json' || !ev.digest || !ev.size)
        return deny();
    const cfg = run.configurations[0], r = p.context.render;
    if (run.configurations.length !== 1 || cfg?.id !== p.viewport || cfg.browser?.name !== 'chromium' || 'chromium-' + cfg.browser?.version !== r.browser ||
        !same(cfg.viewport, { width: r.width, height: r.height }))
        return deny();
    const ctx = { project: s.project, application: s.application, environment: run.environment.id, buildDigest: s.buildDigest, targetDigest: p.pins.targetDigest,
        actorRole: String(p.roleId), page: String(p.targetId), state: String(p.pageState), browser: r.browser, width: r.width, height: r.height, dpr: r.dpr };
    const { artifact, plan, allowed } = files;
    if (!same(ctx, m.context) || artifact !== join(dir, ev.location.path) || !loadReviewFile(plan, 65536).equals(input.planBytes) ||
        a.snapshots.some(x => !loadReviewFile(join(dir, 'snapshot', x.leaf), 65536).equals(x.bytes)))
        return deny();
    const bytes = loadReviewFile(artifact, 32768);
    if (bytes.length !== ev.size || sha(bytes) !== ev.digest)
        return deny();
    const observed = previewFormalUiRecord(input, { runId: s.runId, executionId: rec.id, startedAt: rec.startedAt, finishedAt: rec.finishedAt }, ev, bytes);
    const model = assess(scan);
    if (!same(rec, observed.record) || !['Passed', 'Failed'].includes(rec.status) || !model.valid || model.gate.outcome !== (rec.status === 'Passed' ? 'passed' : 'blocked'))
        return deny();
    const nativeDigest = sha(canonicalJson([...allowed].sort().map(f => ({ path: f.slice(dir.length + 1), digest: sha(loadReviewFile(f, 65536)) }))));
    return { batchId: m.batchId, context: ctx, lane: 'ui', caseId: c.caseId, caseVersion: c.caseVersion, assetDigest: c.assetDigest, planDigest: c.planDigest, runId: c.runId,
        status: rec.status, nativeGate: model.gate.outcome === 'passed' ? 'passed' : 'blocked', nativeDigest, evidence: [{ id: ev.id, digest: ev.digest }],
        assertions: p.assertions.map(a => {
            const f = observed.findings.find(v => v.actualId === a.actualId && v.metric === a.metric);
            if (!f || typeof f.actual !== 'number' || typeof f.expected !== 'number' || typeof f.delta !== 'number')
                return deny();
            return { id: a.id, status: f.outcome === 'matched' ? 'Passed' : 'Failed', evidenceId: ev.id,
                detail: { kind: f.metric, expected: String(f.expected), actual: String(f.actual), delta: f.delta, unit: f.unit, tolerance: f.tolerance } };
        }) };
}
