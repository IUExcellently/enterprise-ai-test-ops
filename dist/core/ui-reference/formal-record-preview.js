import { canonicalJson, indexAssets, isValidAssetId, parseAssetBytes } from '../assets/index.js';
import { compareUiFidelity } from './fidelity.js';
import { preflightFormalUi } from './formal-preflight.js';
const deny = () => { throw new Error('formal-ui-record-projection-rejected'); };
const timestamp = (x) => Number.isFinite(Date.parse(x)) && new Date(x).toISOString() === x;
/**
 * 把已经取得的指标字节投影到现有执行记录结构，未接入正式派发与证据库。
 * 记录只是预览：不预留 Run、不赋予采证权限、不写 RunStore、不计算正式门禁。
 */
export function previewFormalUiRecord(input, ctx, evidence, observed) {
    const approved = preflightFormalUi(input);
    if (!isValidAssetId('TestRun', ctx.runId) || !isValidAssetId('ExecutionRecord', ctx.executionId) ||
        !timestamp(ctx.startedAt) || !timestamp(ctx.finishedAt) || Date.parse(ctx.finishedAt) - Date.parse(ctx.startedAt) < 0 ||
        Date.parse(ctx.finishedAt) - Date.parse(ctx.startedAt) > approved.maxDurationMs || typeof approved.viewport !== 'string')
        return deny();
    const doc = indexAssets({ mode: 'file', entries: [{ path: 'case.json', bytes: input.caseBytes }], files: 1, issues: [] }).documents[0];
    if (!doc || doc.document.kind !== 'TestCase' || !doc.digest)
        return deny();
    const parsed = observed.length > 0 && observed.length <= 32768 ? parseAssetBytes(observed, 'metrics.json', 'json') : null;
    if (!parsed?.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value))
        return deny();
    const data = parsed.value;
    if (Object.keys(data).sort().join(',') !== 'context,protocol,runId,values' || !Array.isArray(data.values))
        return deny();
    const allowed = new Set(approved.assertions.map(a => canonicalJson([a.actualId, a.metric])));
    const facts = new Set();
    for (const raw of data.values) {
        if (!raw || typeof raw !== 'object' || Array.isArray(raw))
            return deny();
        const row = raw, key = canonicalJson([row.actualId, row.metric]);
        if (Object.keys(row).sort().join(',') !== 'actual,actualId,metric' || !allowed.has(key) || facts.has(key) ||
            typeof row.actual !== 'number' || !Number.isFinite(row.actual) || row.actual < 0)
            return deny();
        facts.add(key);
    }
    const comp = compareUiFidelity(input.reference, input.original, { referenceDigest: approved.pins.referenceDigest, runId: ctx.runId, evidenceId: evidence.id,
        evidenceDigest: evidence.digest, review: { state: 'approved', reviewer: input.referenceReviewer, signature: input.referenceSignature } }, evidence, observed, input.referenceKey);
    const incomplete = comp.referenceReview !== 'approved' || comp.findings.length !== approved.assertions.length || facts.size !== allowed.size ||
        comp.findings.some(f => f.outcome === 'indeterminate');
    const steps = doc.document.steps.map(step => {
        const required = approved.assertions.filter(a => a.stepId === step.id);
        const assertions = required.flatMap(a => {
            const f = comp.findings.find(row => row.actualId === a.actualId && row.metric === a.metric);
            if (!f || f.outcome === 'indeterminate')
                return [];
            return [{ id: a.id, description: 'UI 指标：' + f.metric, expected: String(f.expected), actual: String(f.actual), passed: f.outcome === 'matched' }];
        });
        return { id: step.id, caseStep: step.id, title: step.action, status: assertions.some(a => !a.passed) ? 'Failed' :
                assertions.length !== required.length ? assertions.length ? 'Blocked' : 'Not Run' : 'Passed', ...(assertions.length ? { assertions } : {}) };
    });
    const status = incomplete ? 'Blocked' : comp.status === 'failed' ? 'Failed' : 'Passed';
    const reason = { category: 'ui-observation-unverified', message: '缺少必要 UI 观测或上下文、参考及证据不一致' };
    const record = { schemaVersion: 1, kind: 'ExecutionRecord', id: ctx.executionId, run: { id: ctx.runId },
        testCase: { id: approved.caseId, version: approved.caseVersion, digest: doc.digest }, configuration: approved.viewport,
        status, executedBy: { type: 'program', id: 'ai-testops' }, recordedAt: ctx.finishedAt, startedAt: ctx.startedAt, finishedAt: ctx.finishedAt,
        ...(incomplete ? { reason } : {}), attempts: [{ number: 1, status, startedAt: ctx.startedAt, finishedAt: ctx.finishedAt, steps }] };
    return { record, findings: comp.findings, nativeStoreWritten: false, formalGate: 'not-run' };
}
