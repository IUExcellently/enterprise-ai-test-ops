import { resolveReviewedViewport } from '../../core/project-explorer/reviewed-viewport.js';
import { validAssertionValue, sameAssertionValue } from '../../core/project-explorer/personnel-v5.js';
import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { strictStageHasUnexpected } from '../../adapters/fs-run-store/strict-stage.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assess } from '../../core/assessment/model.js';
import { canonicalJson, indexAssets, isValidAssetId, parseAssetBytes } from '../../core/assets/index.js';
import { reviewedDispatchEvidenceName } from '../../core/run/reviewed-dispatch-result.js';
import { loadReviewFile } from './review-bundle.js';
const fail = () => { throw Error('reviewed-dispatch-result-unconfirmed'); };
const same = (a, b) => canonicalJson(a) === canonicalJson(b);
const sha = (raw) => 'sha256:' + createHash('sha256').update(raw).digest('hex');
const digest = (v) => /^sha256:[a-f0-9]{64}$/u.test(v);
const keys = (value, expected) => Object.keys(value).sort().join(' ') === expected;
const object = (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v))
        return fail();
    return v;
};
/** 仅凭预留的外部绑定回读原生合成记录；没有调用执行器、写账本或补造结果的能力。 */
export function readReviewedDispatchClosure(runsDirectory, expectation) {
    const { runId, casePin, planDigest, executorDigest, stageEApprovalDigest, contextDigest, assertions } = expectation;
    if (!isValidAssetId('TestRun', runId) || !isValidAssetId('TestCase', casePin.id) || !Number.isSafeInteger(casePin.version) ||
        ![casePin.digest, planDigest, executorDigest, stageEApprovalDigest, contextDigest].every(digest) ||
        !assertions.length || assertions.length > 64 || new Set(assertions.map(a => a.id)).size !== assertions.length)
        return fail();
    const dir = join(runsDirectory, runId);
    for (const p of [runsDirectory, dir]) {
        const s = lstatSync(p);
        if (p !== realpathSync(p) || !s.isDirectory() || typeof process.getuid !== 'function' || process.getuid() !== s.uid || (s.mode & 0o077) !== 0)
            return fail();
    }
    const scan = scanAssetPath(dir), model = assess(scan), index = indexAssets(scan);
    const runs = index.documents.flatMap(s => s.document.kind === 'TestRun' ? [s.document] : []);
    const executions = index.documents.flatMap(s => s.document.kind === 'ExecutionRecord' ? [s.document] : []);
    const attachments = index.documents.flatMap(s => s.document.kind === 'Evidence' ? [s.document] : []);
    const run = runs[0], record = executions[0], attachment = attachments[0], attempt = record?.attempts[0];
    if (!model.valid || !run || runs.length !== 1 || run.id !== runId || run.state !== 'completed' || run.purpose !== 'formal' ||
        run.environment.id !== 'trusted-synthetic' || !run.labels?.includes('reviewed-dispatch-core') || run.plan.length !== 1 ||
        !same(run.plan[0]?.testCase, casePin) || !record || executions.length !== 1 || record.run.id !== runId ||
        !same(record.testCase, casePin) || run.configurations.length !== 1 || record.configuration !== run.configurations[0]?.id ||
        !['Passed', 'Failed'].includes(record.status) || record.attempts.length !== 1 || !attempt || attempt.status !== record.status ||
        !attachment || attachments.length !== 1 || attachment.run.id !== runId || attachment.execution?.id !== record.id ||
        attachment.attempt !== 1 || attachment.description !== reviewedDispatchEvidenceName || attachment.classification !== 'internal' ||
        attachment.type !== 'other' || attachment.nature !== 'derived' || attachment.mediaType !== 'application/json' ||
        attachment.location.path !== 'artifacts/' + record.id + '/a1/assertions.json')
        return fail();
    const { gatePin, window } = expectation;
    if (gatePin && (!run.baseline?.qualityGatePolicy || !same(gatePin, run.baseline.qualityGatePolicy)))
        return fail();
    if (window && (!Number.isSafeInteger(window.issuedAtMs) || !Number.isSafeInteger(window.expiresAtMs) ||
        Date.parse(attempt.startedAt) < window.issuedAtMs || Date.parse(attempt.finishedAt) > window.expiresAtMs))
        return fail();
    const path = join(dir, attachment.location.path), planPath = join(dir, 'approved-dispatch-plan.txt');
    if (realpathSync(path) !== path || realpathSync(planPath) !== planPath || strictStageHasUnexpected(join(dir, 'artifacts'), new Set([path])))
        return fail();
    const bytes = loadReviewFile(path, 32768), plan = loadReviewFile(planPath, 65536);
    if (bytes.length !== attachment.size || sha(bytes) !== attachment.digest || sha(plan) !== planDigest)
        return fail();
    const p = parseAssetBytes(plan, 'plan.json', 'json');
    if (!p.ok || !same(object(p.value).assertions, assertions))
        return fail();
    const pl = object(p.value), viewport = resolveReviewedViewport(pl.viewportId, pl.targetId, pl.version);
    if (pl.viewportId !== record.configuration || expectation.viewportId !== undefined && pl.viewportId !== expectation.viewportId)
        return fail();
    const parsed = parseAssetBytes(bytes, 'observation.json', 'json');
    if (!parsed.ok)
        return fail();
    const o = object(parsed.value), vp = run.configurations[0];
    if ((expectation.catalogReviewDigest !== undefined && (!digest(expectation.catalogReviewDigest) || o.catalogReviewDigest !== expectation.catalogReviewDigest)) || !keys(o, 'browserVersion ' + (expectation.catalogReviewDigest ? 'catalogReviewDigest ' : '') + 'contextDigest executionId executorDigest nativeTestCase networkRequests observations planDigest runId scope stageEApprovalDigest version viewport') || o.version !== 1 || o.scope !== 'synthetic-engineering-only' || o.runId !== runId || o.executionId !== record.id ||
        o.planDigest !== planDigest || o.executorDigest !== executorDigest || o.stageEApprovalDigest !== stageEApprovalDigest ||
        o.contextDigest !== contextDigest || !same(o.nativeTestCase, casePin) || o.networkRequests !== 0 ||
        !same(o.viewport, viewport) || !same(vp?.viewport, { width: viewport.width, height: viewport.height }) ||
        typeof o.browserVersion !== 'string' || !o.browserVersion || o.browserVersion !== vp?.browser?.version ||
        !Array.isArray(o.observations) || o.observations.length !== assertions.length)
        return fail();
    const native = attempt.steps.flatMap(s => (s.assertions ?? []).map(q => ({ stepId: s.caseStep, q })));
    if (native.length !== assertions.length)
        return fail();
    const results = o.observations.map((raw, i) => {
        const q = object(raw), expected = assertions[i], row = native[i];
        if (!keys(q, 'actual expectations expected id kind observedAt passed stepId') || !Array.isArray(q.expectations) ||
            q.expectations.length === 0 || q.expectations.length > 64 || q.expectations.some(x => {
            const e = object(x);
            return !keys(e, 'headDigest id revision') || typeof e.id !== 'string' || typeof e.revision !== 'number' ||
                !Number.isSafeInteger(e.revision) || e.revision < 1 || typeof e.headDigest !== 'string' || !digest(e.headDigest);
        }) || !expected || !row || q.id !== expected.id || q.stepId !== expected.stepId || q.kind !== expected.kind || !sameAssertionValue(q.expected, expected.expected) ||
            !validAssertionValue(expected.kind, q.actual) || q.passed !== sameAssertionValue(q.expected, q.actual) || typeof q.observedAt !== 'string' ||
            !Number.isFinite(Date.parse(q.observedAt)) || q.observedAt < attempt.startedAt || q.observedAt > attempt.finishedAt ||
            row.stepId !== q.stepId || row.q.id !== q.id || row.q.passed !== q.passed || row.q.expected !== JSON.stringify(q.expected) || row.q.actual !== JSON.stringify(q.actual))
            return fail();
        return { id: expected.id, stepId: expected.stepId, kind: expected.kind, expected: expected.expected, actual: q.actual, passed: q.passed, observedAt: q.observedAt };
    });
    const outcome = results.every(q => q.passed) ? 'passed' : 'failed';
    const gate = model.gate.outcome;
    const selectedPolicy = run.baseline?.qualityGatePolicy;
    const approvedPolicy = index.documents.find(x => x.document.kind === 'QualityGatePolicy' &&
        x.document.id === selectedPolicy?.id && x.document.version === selectedPolicy.version && x.digest === selectedPolicy.digest)?.document;
    if (!approvedPolicy || approvedPolicy.kind !== 'QualityGatePolicy')
        return fail();
    const businessRules = new Set(['run:critical', ...approvedPolicy.rules.filter(rule => rule.type === 'cases-passed').map(rule => rule.id)]);
    if ((outcome === 'passed') !== (record.status === 'Passed') ||
        (outcome === 'passed' ? gate !== 'passed' : gate !== 'blocked' || !model.gate.reasons.length ||
            model.gate.reasons.some(r => !businessRules.has(r))) ||
        model.gate.checks.some(check => check.outcome === 'unknown'))
        return fail();
    const nativeDigest = sha(Buffer.from(canonicalJson(scan.entries.map(entry => ({ path: entry.path, digest: sha(Buffer.from(entry.bytes)) }))
        .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0))));
    return { runId, nativeDigest, executionId: record.id, evidenceId: attachment.id, evidenceDigest: attachment.digest, outcome, gate, assertions: results,
        productionTrustEstablished: false };
}
