import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { strictStageHasUnexpected } from '../../adapters/fs-run-store/strict-stage.js';
import { canonicalJson, indexAssets, parseAssetBytes } from '../../core/assets/index.js';
import { assess } from '../../core/assessment/model.js';
import { previewFormalUiRecord } from '../../core/ui-reference/formal-record-preview.js';
import { loadReviewFile } from '../cli/review-bundle.js';
import { assembleFormalUiArtifacts } from './formal-ui-store.js';
import { verifyFormalUiSignatures } from './formal-ui-permit.js';
const deny = () => { throw Error('joint-ui-readback-denied'); };
const sha = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const same = (a, b) => canonicalJson(a) === canonicalJson(b);
/** 联合许可同时固定独立运行及采证签署原文与签名；审核公钥随原文摘要一起绑定。 */
export function jointUiPermitDigest(args) {
    const signed = verifyFormalUiSignatures(...args);
    return sha(canonicalJson({ run: sha(signed.run), evidence: sha(signed.evidence), signatures: args[3] }));
}
/** 不读取任意外部目标；回读固定原生仓，按签署原文和数值逐项重建执行及门禁。 */
export function readJointUiNative(m, args, uiRuns, pinned, window) {
    const [input, s] = args, c = m.cases[1], data = verifyFormalUiSignatures(...args), a = assembleFormalUiArtifacts(input, s), p = a.plan;
    if (jointUiPermitDigest(args) !== pinned || s.runsDirectory !== uiRuns || s.runId !== c.runId || s.batchId !== m.batchId ||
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
    const scan = scanAssetPath(dir), idx = indexAssets(scan);
    if (!idx.report.ok || scan.issues.length)
        return deny();
    const only = (kind) => { const hits = idx.documents.filter(d => d.kind === kind); return hits.length === 1 ? hits[0].document : undefined; };
    const run = only('TestRun'), ev = only('Evidence'), rec = only('ExecutionRecord');
    if (run?.kind !== 'TestRun' || run.state !== 'completed' || run.purpose !== 'formal' || run.id !== s.runId || run.environment.id !== 'trusted-synthetic' ||
        !same(run.plan, [{ testCase: a.test.ref, configurations: [p.viewport] }]) || !same(run.baseline?.qualityGatePolicy, a.gate.ref) || !run.labels?.includes('formal-ui-numeric') ||
        ev?.kind !== 'Evidence' || rec?.kind !== 'ExecutionRecord' || ev.run.id !== s.runId || ev.execution?.id !== rec.id || ev.attempt !== 1 || ev.type !== 'other' || ev.nature !== 'raw' ||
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
    const artifact = join(dir, ev.location.path), plan = join(dir, 'approved-ui-plan.txt');
    const allowed = new Set([join(dir, s.runId + '.json'), join(dir, 'executions', rec.id + '.json'), join(dir, 'evidence', ev.id + '.json'), artifact, plan, ...a.snapshots.map(x => join(dir, 'snapshot', x.leaf))]);
    if (!same(ctx, m.context) || strictStageHasUnexpected(dir, allowed) || !loadReviewFile(plan, 65536).equals(input.planBytes) ||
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
