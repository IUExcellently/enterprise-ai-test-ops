import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, isAbsolute, extname } from 'node:path';
import { RunStore } from '../../adapters/fs-run-store/store.js';
import { strictStageHasUnexpected } from '../../adapters/fs-run-store/strict-stage.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assess } from '../../core/assessment/model.js';
import { renderReport } from '../../core/assessment/render.js';
import { canonicalJson, createAssetId, indexAssets, isValidAssetId } from '../../core/assets/index.js';
import { createStrictEvidence, strictEvidenceDigest } from '../../core/strict-evidence/index.js';
import { preflightFormalUi } from '../../core/ui-reference/formal-preflight.js';
import { previewFormalUiRecord } from '../../core/ui-reference/formal-record-preview.js';
import { loadReviewFile } from '../cli/review-bundle.js';
import { collectFormalUiNative, isCollectedFormalUiNative } from './formal-ui-native.js';
const denied = () => { throw new Error('formal-ui-store-rejected'); };
const hash = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const json = (v) => canonicalJson(v) + '\n';
const actor = { type: 'program', id: 'ai-testops' };
const profile = 'formal-ui-numeric';
const proofName = '受信合成 UI 数值观测';
const contained = (base, p) => { const r = relative(base, p); return !r || (!r.startsWith('../') && r !== '..' && !isAbsolute(r)); };
function privateRoot(path) {
    const s = lstatSync(path);
    if (!s.isDirectory() || realpathSync.native(path) !== path || s.uid !== process.getuid?.() || (s.mode & 0o777) !== 0o700)
        return denied();
}
/** 由托管者读取真实原生资产并计算独立快照摘要；目录和用例均须来自显式范围。 */
export function assembleFormalUiArtifacts(input, scope) {
    const plan = preflightFormalUi(input);
    if (typeof plan.viewport !== 'string' || typeof plan.caseVersion !== 'number')
        return denied();
    const viewport = { id: plan.viewport, width: plan.context.render.width, height: plan.context.render.height };
    const roots = [scope.assetsDirectory, scope.runsDirectory, scope.ledgerDirectory];
    for (const a of roots)
        privateRoot(a);
    if (roots.some((a, i) => roots.some((b, j) => i !== j && contained(a, b))))
        return denied();
    const scan = scanAssetPath(scope.assetsDirectory), idx = indexAssets(scan);
    if (scan.mode !== 'collection' || !idx.report.ok || scan.issues.length)
        return denied();
    const load = (kind, id, version) => {
        const matches = idx.documents.filter(d => d.kind === kind && d.document.id === id && 'version' in d.document && (version === undefined || d.document.version === version));
        const h = matches[0];
        if (matches.length !== 1 || !h?.digest || !('version' in h.document) || !('review' in h.document) ||
            h.document.review.status !== 'approved' || h.document.review.approval?.by.type !== 'human')
            return denied();
        const path = join(scope.assetsDirectory, h.file), row = scan.entries.find(x => x.path === h.file), bytes = loadReviewFile(path, 65536);
        if (realpathSync.native(path) !== path || !row || !Buffer.from(row.bytes).equals(bytes) || !Buffer.from(bytes.toString('utf8')).equals(bytes))
            return denied();
        const ref = { id, version: h.document.version, digest: h.digest };
        return { ref, bytes, path, leaf: id + '@' + ref.version + extname(h.file), doc: h.document };
    };
    const test = load('TestCase', plan.caseId, plan.caseVersion), gate = load('QualityGatePolicy', scope.gateId);
    if (test.doc.kind !== 'TestCase' || gate.doc.kind !== 'QualityGatePolicy' || !test.bytes.equals(input.caseBytes) ||
        !gate.doc.rules.some(r => r.type === 'cases-passed' && r.level === 'blocking' && !r.params.labels && !r.params.priorities) ||
        !gate.doc.rules.some(r => r.type === 'required-evidence' && r.level === 'blocking' && !r.params.statuses &&
            r.params.testTypes.includes('ui') && r.params.evidenceTypes.includes('other')))
        return denied();
    const uniq = (a) => [...new Map(a.map(x => [x.leaf, x])).values()];
    const criteria = uniq(test.doc.covers.map(x => load('AcceptanceCriterion', x.id, x.version)));
    const requirements = uniq(criteria.map(x => x.doc.kind === 'AcceptanceCriterion' ? load('Requirement', x.doc.requirement.id, x.doc.requirement.version) : denied()));
    const snapshots = [test, gate, ...criteria, ...requirements];
    const assetsDigest = hash(json(snapshots.map(x => ({ ref: x.ref, raw: hash(x.bytes), leaf: x.leaf }))));
    return { plan, viewport, test, gate, criteria, requirements, snapshots, assetsDigest };
}
/** 内部仓内合成入口：只接受真实浏览器采集后返回的结构化数值，不接收调用者提交的观测。 */
export function runFormalUiInStore(input, scope, authority, signatures) {
    return runFormalUiInStoreWithAdmission(input, scope, authority, signatures);
}
/** 仅供受信的联合批次宿主：只有当前同一个受限浏览器已建立空白页才预留 lane。 */
export async function runFormalUiInStoreWithAdmission(original, requestedScope, authority, approvedSignatures, onAdmitted) {
    // 固化异步边界的输入；公钥对象只读，计划、参考和元数据不引用调用方的可变对象。
    const input = { ...original, planBytes: Buffer.from(original.planBytes), caseBytes: Buffer.from(original.caseBytes),
        original: Buffer.from(original.original), reference: structuredClone(original.reference), trusted: { ...original.trusted } };
    const scope = { ...requestedScope }, trust = { ...authority }, signatures = { ...approvedSignatures };
    const x = assembleFormalUiArtifacts(input, scope), { runId } = scope, recordName = runId + '.json';
    if (!isValidAssetId('TestRun', runId) || x.assetsDigest !== scope.assetsDigest || strictEvidenceDigest(profile) !== x.plan.pins.evidencePolicyDigest)
        return denied();
    const startedAt = new Date().toISOString(), executionId = createAssetId('ExecutionRecord'), evidenceId = createAssetId('Evidence');
    const planBytes = Buffer.from(input.planBytes), cfg = x.viewport;
    const manifest = { schemaVersion: 1, kind: 'TestRun', id: runId, title: '受信合成人员页面 UI 数值', purpose: 'formal',
        state: 'running', createdAt: startedAt, startedAt, recordedBy: actor, trigger: { type: 'manual', by: actor },
        environment: { id: 'trusted-synthetic', name: '本机固定合成 UI 数值' },
        configurations: [{ id: cfg.id, browser: { name: 'chromium' }, viewport: { width: cfg.width, height: cfg.height } }],
        plan: [{ testCase: x.test.ref, configurations: [cfg.id] }],
        baseline: { qualityGatePolicy: x.gate.ref, requirements: x.requirements.map(s => s.ref), acceptanceCriteria: x.criteria.map(s => s.ref) },
        execution: { engine: { name: 'playwright', version: '1.65.2' }, timeoutMs: x.plan.maxDurationMs, retries: 0,
            scripts: [{ path: 'approved-ui-plan.txt', size: planBytes.length, digest: hash(planBytes) }] },
        labels: ['formal-ui-numeric', 'synthetic-engineering'] };
    let store, finalized = false;
    try {
        const observed = await collectFormalUiNative(input, scope, trust, signatures, () => {
            if (store || !x.snapshots.every(s => loadReviewFile(s.path, 65536).equals(s.bytes)))
                return denied();
            store = RunStore.create(scope.runsDirectory, runId);
            store.writeNew(recordName, json(manifest));
            store.writeNew('approved-ui-plan.txt', planBytes.toString('utf8'));
            for (const s of x.snapshots)
                store.writeNew('snapshot/' + s.leaf, s.bytes.toString('utf8'));
            return Promise.resolve();
        }, onAdmitted);
        if (!store || !isCollectedFormalUiNative(observed))
            return denied();
        const current = store;
        const evidence = { schemaVersion: 1, id: evidenceId, kind: 'Evidence', run: { id: runId }, execution: { id: executionId }, attempt: 1,
            type: 'other', nature: 'raw', description: proofName, createdAt: observed.finishedAt, recordedBy: actor,
            location: { path: 'artifacts/' + executionId + '/a1/ui-metrics.json' }, mediaType: 'application/json', digest: hash(observed.observed),
            size: observed.observed.length, classification: 'internal', redaction: { status: 'not-required' } };
        const out = previewFormalUiRecord(input, { runId, executionId, startedAt: observed.startedAt, finishedAt: observed.finishedAt }, evidence, observed.observed);
        if (out.record.status !== 'Passed' && out.record.status !== 'Failed')
            return denied();
        const state = out.record.status === 'Passed' ? 'passed' : 'failed';
        const strict = createStrictEvidence(profile, x.plan.pins.evidencePolicyDigest, [cfg]), work = join(current.dir, '.work'), f = join(work, 'ui-metrics.json');
        const accept = strict.admit(cfg, 'observation', observed.observed, state, b => b.equals(observed.observed));
        mkdirSync(work, { mode: 0o700 });
        try {
            writeFileSync(f, observed.observed, { mode: 0o600, flag: 'wx' });
            if (!strict.complete(new Map([[cfg.id, state]])) || strictStageHasUnexpected(work, new Set([f])))
                return denied();
            const stored = current.storeEvidence({ ...evidence, source: { kind: 'file', path: f } }, work, accept);
            if (!('digest' in stored) || !stored.digest || stored.digest !== evidence.digest || stored.size !== evidence.size)
                return denied();
            current.writeNew('evidence/' + evidenceId + '.json', json(stored));
        }
        finally {
            current.remove('.work');
        }
        current.writeNew('executions/' + executionId + '.json', json(out.record));
        current.replace(recordName, json({ ...manifest, state: 'completed', finishedAt: observed.finishedAt,
            configurations: [{ ...manifest.configurations[0], browser: { name: 'chromium', version: observed.browserVersion } }] }));
        const assessment = assess(scanAssetPath(current.dir));
        if (!assessment.valid || assessment.gate.outcome !== (state === 'passed' ? 'passed' : 'blocked'))
            return denied();
        finalized = true;
        return { status: 'completed', runId, dir: current.dir, record: out.record,
            evidence: { id: evidence.id, digest: evidence.digest }, findingDetails: out.findings, assessment, report: renderReport(assessment, 'html'),
            productionTrustEstablished: false };
    }
    catch (e) {
        if (!store || finalized)
            throw e;
        store.replace(recordName, json({ ...manifest, state: 'aborted', finishedAt: new Date().toISOString(),
            abortReason: { category: 'engine-error', message: '浏览器、采集或证据验证未完全通过；不重放' } }));
        return { status: 'aborted', runId, dir: store.dir, gate: 'blocked', productionTrustEstablished: false };
    }
}
