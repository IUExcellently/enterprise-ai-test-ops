import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { arch, platform, release } from 'node:os';
import { extname, join, sep } from 'node:path';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { RunStore } from '../../adapters/fs-run-store/store.js';
import { strictStageHasUnexpected } from '../../adapters/fs-run-store/strict-stage.js';
import { isReviewedDispatchResult, runReviewedSyntheticDispatch } from '../../adapters/playwright/reviewed-dispatch.js';
import { assess } from '../../core/assessment/model.js';
import { renderReport } from '../../core/assessment/render.js';
import { canonicalJson, contentDigest, createAssetId, indexAssets, parseAssetBytes } from '../../core/assets/index.js';
import { isRecomputedExpectationMerge } from '../../core/project-explorer/expectation-merge.js';
import { projectReviewedDispatchResult, reviewedDispatchActor, reviewedDispatchEvidenceName } from '../../core/run/reviewed-dispatch-result.js';
import { createStrictEvidence, strictEvidenceDigest } from '../../core/strict-evidence/index.js';
import { loadReviewFile } from './review-bundle.js';
import { resolveReviewedViewport } from '../../core/project-explorer/reviewed-viewport.js';
const engine = 'reviewed-dispatch-core';
const deny = () => { throw Error('reviewed-dispatch-run-boundary'); };
const hash = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const json = (value) => JSON.stringify(value, null, 2) + '\n';
const within = (a, b) => a === b || a.startsWith(b + sep);
function privateDirectory(path) {
    const real = realpathSync(path), st = lstatSync(real);
    if (path !== real || !st.isDirectory() || !process.getuid || st.uid !== process.getuid() || (st.mode & 0o077) !== 0)
        return deny();
    return real;
}
/** 只接受同一已核验合并视图的原生用例，不接受同 ID 的任意资产代换。 */
export function assembleReviewedDispatchRun(input, proof) {
    const runs = privateDirectory(input.runsDirectory), assets = privateDirectory(input.assetsDirectory);
    if (within(runs, assets) || within(assets, runs) || !isRecomputedExpectationMerge(input.merge))
        return deny();
    const planBytes = Buffer.from(proof.planBytes);
    const parsed = parseAssetBytes(planBytes, 'dispatch-plan.json', 'json');
    if (!parsed.ok || hash(planBytes) !== proof.approval.planDigest || proof.approval.mergeDigest !== input.merge.mergeDigest)
        return deny();
    const plan = parsed.value;
    if (![3, 4, 5, 6, 7].includes(plan.version) || 'tc-' + plan.caseId !== input.merge.caseAssetId || plan.caseVersion !== input.merge.caseDraft.version ||
        !Array.isArray(plan.assertions) || !Number.isSafeInteger(plan.maxDurationMs))
        return deny();
    const scan = scanAssetPath(assets), collection = indexAssets(scan);
    if (scan.mode !== 'collection' || !collection.report.ok || scan.issues.length)
        return deny();
    const load = (kind, id, version) => {
        const matches = collection.documents.filter(d => d.kind === kind && d.document.id === id && 'version' in d.document && d.document.version === version);
        const hit = matches[0];
        if (matches.length !== 1 || !hit || !hit.digest || !version || !('review' in hit.document) ||
            hit.document.review.status !== 'approved' || hit.document.review.approval?.by.type !== 'human')
            return deny();
        const entry = scan.entries.find(x => x.path === hit.file), abs = join(assets, hit.file);
        if (!entry || realpathSync(abs) !== abs)
            return deny();
        const bytes = Buffer.from(entry.bytes);
        if (!loadReviewFile(abs, 65536).equals(bytes))
            return deny();
        const pin = { id, version, digest: hit.digest };
        return { pin, bytes, abs, document: hit.document, leaf: id + '@' + version + extname(hit.file) };
    };
    const test = load('TestCase', input.merge.caseAssetId, input.merge.caseDraft.version);
    const gate = load('QualityGatePolicy', input.gateId, input.gateVersion);
    if (test.document.kind !== 'TestCase' || test.document.testType !== 'ui' || gate.document.kind !== 'QualityGatePolicy' ||
        test.pin.digest !== contentDigest(input.merge.caseDraft) || !test.document.covers.length ||
        !gate.document.rules.some(r => r.type === 'cases-passed' && r.level === 'blocking' && !r.params.labels && !r.params.priorities) ||
        !gate.document.rules.some(r => r.type === 'required-evidence' && r.level === 'blocking' && !r.params.statuses &&
            r.params.testTypes.includes('ui') && r.params.evidenceTypes.includes('other')))
        return deny();
    const distinct = (records) => [...new Map(records.map(x => [x.leaf, x])).values()];
    const ac = distinct(test.document.covers.map(a => load('AcceptanceCriterion', a.id, a.version)));
    const req = distinct(ac.map(a => a.document.kind === 'AcceptanceCriterion' ?
        load('Requirement', a.document.requirement.id, a.document.requirement.version) : deny()));
    const snapshots = [test, gate, ...ac, ...req], policy = strictEvidenceDigest(engine);
    const contextDigest = hash(canonicalJson({ kind: 'reviewed-dispatch-output-v1', runs,
        snapshots: snapshots.map(s => ({ pin: s.pin, digest: hash(s.bytes) })), policy }));
    return { runs, assets, planBytes, plan, test, steps: test.document.steps, gate, ac, req, snapshots, contextDigest, evidencePolicyDigest: policy };
}
/** 内部受信合成入口；没有用户 URL、脚本、浏览器替身或结果注入。 */
export async function runReviewedDispatchInStore(input, runtime) {
    const a = assembleReviewedDispatchRun(input, runtime), ledger = privateDirectory(runtime.spec.ledgerDirectory);
    if ([a.runs, a.assets].some(p => within(ledger, p) || within(p, ledger)) ||
        runtime.spec.contextDigest !== a.contextDigest || runtime.spec.evidencePolicyDigest !== a.evidencePolicyDigest)
        return deny();
    const { width, height } = resolveReviewedViewport(a.plan.viewportId, a.plan.targetId, a.plan.version), viewport = { id: a.plan.viewportId, width, height };
    const runId = runtime.spec.runId, configId = viewport.id, manifestPath = runId + '.json';
    const startedAt = new Date().toISOString();
    const manifest = { schemaVersion: 1, kind: 'TestRun', id: runId, title: a.plan.version === 7 ? '受审工单导航' : a.plan.version === 6 ? '受信有限控件计划' : a.plan.version === 3 ? '受信合成交接方式' : a.plan.version === 5 ? '受信合成人员查询' : '受信合成选择计划', purpose: 'formal', state: 'running',
        createdAt: startedAt, startedAt, recordedBy: reviewedDispatchActor, trigger: { type: 'manual', by: reviewedDispatchActor },
        environment: { id: 'trusted-synthetic', name: '仅本机禁网合成文档' },
        configurations: [{ id: configId, browser: { name: 'chromium' }, os: { name: platform(), version: release() + ' ' + arch() },
                viewport: { width: viewport.width, height: viewport.height } }],
        plan: [{ testCase: a.test.pin, configurations: [configId] }],
        baseline: { qualityGatePolicy: a.gate.pin, requirements: a.req.map(s => s.pin), acceptanceCriteria: a.ac.map(s => s.pin) },
        execution: { engine: { name: 'playwright', version: '1.65.2' }, timeoutMs: a.plan.maxDurationMs, retries: 0,
            scripts: [{ path: 'approved-dispatch-plan.txt', digest: runtime.approval.planDigest, size: a.planBytes.length }] },
        labels: ['reviewed-dispatch-core', 'synthetic-engineering'],
    };
    let store;
    const registerRun = () => {
        if (store || !a.snapshots.every(s => loadReviewFile(s.abs, 65536).equals(s.bytes)))
            return deny();
        store = RunStore.create(a.runs, runId);
        store.writeNew(manifestPath, json(manifest));
        for (const s of a.snapshots)
            store.writeNew('snapshot/' + s.leaf, s.bytes.toString('utf8'));
        store.writeNew('approved-dispatch-plan.txt', a.planBytes.toString('utf8'));
    };
    let result;
    let problem;
    try {
        result = await runReviewedSyntheticDispatch({ ...runtime, planBytes: a.planBytes, registerRun });
    }
    catch (e) {
        if (!store)
            throw e;
        problem = '合成浏览器运行中止或结果未确认，禁止重放';
    }
    if (!store)
        return deny();
    const immutable = store;
    const verified = result && isReviewedDispatchResult(result) && result.runId === runId && result.caseId === a.test.pin.id &&
        result.caseVersion === a.test.pin.version && result.planDigest === runtime.approval.planDigest &&
        result.executorDigest === runtime.approval.executorDigest && result.mode === runtime.spec.mode &&
        result.contextDigest === a.contextDigest && result.evidencePolicyDigest === a.evidencePolicyDigest && result.viewport.width === viewport.width &&
        result.viewport.height === viewport.height && result.viewport.dpr === 1 && result.networkRequests === 0 ? result : undefined;
    if (!verified)
        problem ??= '浏览器结果与获准计划、组件或 CSS 视口不一致';
    const executionId = createAssetId('ExecutionRecord'), finishedAt = verified?.finishedAt ?? new Date().toISOString();
    const record = projectReviewedDispatchResult({ runId, executionId, configuration: configId, testCase: a.test.pin, steps: a.steps,
        expected: a.plan.assertions, actual: verified?.assertions ?? [], startedAt: verified?.startedAt ?? startedAt, finishedAt, ...(problem ? { problem } : {}) });
    immutable.writeNew('executions/' + record.id + '.json', json(record));
    if (record.status === 'Error')
        problem ??= '必要断言验证不完整';
    if (verified && record.status !== 'Error') {
        const dir = join(immutable.dir, '.work'), file = join(dir, 'assertions.json'), id = createAssetId('Evidence');
        try {
            const observed = Buffer.from(json({ ...(verified.catalogReviewDigest ? { catalogReviewDigest: verified.catalogReviewDigest } : {}), version: 1, scope: 'synthetic-engineering-only', runId, executionId, planDigest: verified.planDigest,
                executorDigest: verified.executorDigest, stageEApprovalDigest: runtime.approval.approvalDigest, contextDigest: a.contextDigest,
                nativeTestCase: a.test.pin, browserVersion: verified.browserVersion, viewport: verified.viewport, networkRequests: 0,
                observations: verified.assertions.map(q => ({ id: q.id, stepId: q.stepId, kind: q.kind, expected: q.expected, actual: q.actual,
                    passed: q.passed, observedAt: q.observedAt, expectations: input.merge.bindings.filter(b => b.stepId === q.stepId).map(b => ({ id: b.expectationId, revision: b.revision, headDigest: b.headDigest })) })) }));
            const outcome = record.status === 'Failed' ? 'failed' : 'passed';
            const strict = createStrictEvidence(engine, a.evidencePolicyDigest, [viewport]);
            const admit = strict.admit(viewport, 'observation', observed, outcome, b => b.equals(observed));
            mkdirSync(dir, { mode: 0o700 });
            writeFileSync(file, observed, { mode: 0o600, flag: 'wx' });
            if (!strict.complete(new Map([[configId, outcome]])) || strictStageHasUnexpected(dir, new Set([file])))
                return deny();
            const ev = immutable.storeEvidence({ schemaVersion: 1, kind: 'Evidence', id, run: { id: runId }, execution: { id: executionId }, attempt: 1,
                type: 'other', nature: 'derived', description: reviewedDispatchEvidenceName, createdAt: finishedAt, recordedBy: reviewedDispatchActor,
                location: { path: 'artifacts/' + executionId + '/a1/assertions.json' }, mediaType: 'application/json',
                redaction: { status: 'not-required' }, classification: 'internal', source: { kind: 'file', path: file } }, dir, admit);
            if (!('digest' in ev))
                return deny();
            immutable.writeNew('evidence/' + id + '.json', json(ev));
        }
        catch {
            problem = '逐断言证据未完整通过白名单，不放行';
        }
        finally {
            try {
                immutable.remove('.work');
            }
            catch {
                problem = '合成证据暂存清理未确认';
            }
        }
    }
    const assessedManifest = { ...manifest, state: problem ? 'aborted' : 'completed', finishedAt,
        ...(verified ? { configurations: [{ ...manifest.configurations[0], browser: { name: 'chromium', version: verified.browserVersion } }] } : {}),
        ...(problem ? { abortReason: { category: 'engine-error', message: problem } } : {}) };
    immutable.replace(manifestPath, json(assessedManifest));
    const assessment = assess(scanAssetPath(immutable.dir));
    return { runId, dir: immutable.dir, record, assessment, report: renderReport(assessment, 'html'), productionTrustEstablished: false };
}
