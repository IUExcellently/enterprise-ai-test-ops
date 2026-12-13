import { canonicalJson, isValidAssetId } from '../assets/index.js';
import { digestTableBytes } from '../table-intake/review.js';
const deny = () => { throw new Error('native-joint-admission-rejected'); };
const token = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9._-]{0,95}$/u.test(s);
const digest = (v) => typeof v === 'string' && /^sha256:[a-f0-9]{64}$/u.test(v);
const array = (v) => Array.isArray(v);
const statuses = ['Passed', 'Failed', 'Blocked', 'Skipped', 'Not Run', 'Flaky', 'Error'];
function admissible(c) {
    return c && [c.project, c.application, c.environment, c.actorRole, c.page, c.state, c.browser].every(token) &&
        digest(c.buildDigest) && digest(c.targetDigest) && Number.isInteger(c.width) && c.width >= 240 && c.width <= 4096 &&
        Number.isInteger(c.height) && c.height >= 240 && c.height <= 4096 && Number.isFinite(c.dpr) && c.dpr >= 1 && c.dpr <= 4;
}
export function jointAdmissionDigest(m) { return digestTableBytes(Buffer.from(canonicalJson(m))); }
function same(a, b) { return canonicalJson(a) === canonicalJson(b); }
function detailIsValid(d) {
    const scalar = (v, max) => typeof v === 'string' && v.length <= max && Array.from(v).every(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127);
    return d && Object.keys(d).every(k => ['kind', 'expected', 'actual', 'delta', 'tolerance', 'unit'].includes(k)) &&
        scalar(d.kind, 64) && scalar(d.expected, 512) && scalar(d.actual, 512) && (d.unit === undefined || scalar(d.unit, 32)) &&
        (d.delta === undefined || Number.isFinite(d.delta)) && (d.tolerance === undefined || Number.isFinite(d.tolerance) && d.tolerance >= 0);
}
/**
 * 仅供受信托管层使用。清单摘要来自托管者而非项目声明；回读器须实际重验原生 Run、账本与证据字节。
 * 不接收工程报告作为回读，不创建、修改、派发运行，也不授予证据采集权限。
 */
export async function assessNativeJointBatch(admission, independentPin, readVerifiedNative) {
    if (!admission || admission.version !== 1 || admission.kind !== 'same-source-joint-admission' || !token(admission.batchId) ||
        !admissible(admission.context) || !array(admission.cases) || admission.cases.length < 2 || admission.cases.length > 16 ||
        !admission.cases.some(c => c?.lane === 'business') || !admission.cases.some(c => c?.lane === 'ui') ||
        jointAdmissionDigest(admission) !== independentPin)
        return deny();
    // 固化调用快照，防止托管异步回读期间改变已固定的范围、身份或断言。
    const frozen = structuredClone(admission);
    const runs = new Set(), cases = new Set(), evidenceIds = new Set();
    for (const c of frozen.cases) {
        if ((c.lane !== 'business' && c.lane !== 'ui') || typeof c.caseId !== 'string' || !isValidAssetId('TestCase', c.caseId) ||
            !Number.isSafeInteger(c.caseVersion) || c.caseVersion < 1 || !digest(c.assetDigest) || !digest(c.planDigest) ||
            typeof c.runId !== 'string' || !isValidAssetId('TestRun', c.runId) || runs.has(c.runId) || cases.has(c.caseId) ||
            !array(c.requiredAssertions) || c.requiredAssertions.length < 1 || c.requiredAssertions.length > 64 ||
            !c.requiredAssertions.every(token) || new Set(c.requiredAssertions).size !== c.requiredAssertions.length)
            return deny();
        runs.add(c.runId);
        cases.add(c.caseId);
    }
    const rows = [];
    for (const c of frozen.cases) {
        const batch = { batchId: frozen.batchId, context: frozen.context };
        const r = await readVerifiedNative(structuredClone(c), structuredClone(batch));
        const casePins = { caseVersion: c.caseVersion, assetDigest: c.assetDigest, planDigest: c.planDigest };
        if (!r) {
            rows.push({ lane: c.lane, caseId: c.caseId, expectedRunId: c.runId, nativeRunId: null, status: 'Not Run',
                gate: 'blocked', reason: 'native-run-unverified', requiredAssertions: c.requiredAssertions.length, evidenceCount: 0,
                ...casePins, nativeDigest: null, assertions: c.requiredAssertions.map(id => ({ id, status: 'Not Run', evidenceId: null, evidenceDigest: null })) });
            continue;
        }
        if (r.batchId !== batch.batchId || !admissible(r.context) || !same(r.context, batch.context) ||
            r.lane !== c.lane || r.caseId !== c.caseId || r.caseVersion !== c.caseVersion || r.assetDigest !== c.assetDigest ||
            r.planDigest !== c.planDigest || r.runId !== c.runId || !statuses.includes(r.status) || !digest(r.nativeDigest) ||
            !array(r.evidence) || r.evidence.length > 64 || !array(r.assertions) || r.assertions.length > 64 ||
            (r.nativeGate !== 'passed' && r.nativeGate !== 'blocked'))
            return deny();
        const local = new Map(), seen = new Map();
        for (const e of r.evidence) {
            if (typeof e.id !== 'string' || !isValidAssetId('Evidence', e.id) || !digest(e.digest) || evidenceIds.has(e.id))
                return deny();
            evidenceIds.add(e.id);
            local.set(e.id, e.digest);
        }
        let necessaryPass = true, evidenceComplete = true;
        const referenced = new Set();
        for (const a of r.assertions) {
            if (!c.requiredAssertions.includes(a.id) || seen.has(a.id) || !statuses.includes(a.status) ||
                (a.evidenceId !== null && !local.has(a.evidenceId)) || (a.detail !== undefined && (!a.evidenceId || !detailIsValid(a.detail))))
                return deny();
            if (a.evidenceId !== null)
                referenced.add(a.evidenceId);
            seen.set(a.id, a);
            if (a.status !== 'Passed')
                necessaryPass = false;
            if (a.evidenceId === null)
                evidenceComplete = false;
        }
        if (referenced.size !== local.size)
            return deny();
        const complete = seen.size === c.requiredAssertions.length && evidenceComplete;
        const passed = r.status === 'Passed' && r.nativeGate === 'passed' && complete && necessaryPass;
        const reason = passed ? 'all-required-native-assertions-passed' : !complete ? 'required-assertion-or-evidence-missing' : !necessaryPass ? 'required-assertion-not-passed' : 'native-status-or-gate-blocked';
        rows.push({ lane: c.lane, caseId: c.caseId, expectedRunId: c.runId, nativeRunId: r.runId, status: r.status,
            gate: passed ? 'passed' : 'blocked', reason, requiredAssertions: c.requiredAssertions.length, evidenceCount: local.size,
            ...casePins, nativeDigest: r.nativeDigest, assertions: c.requiredAssertions.map(id => {
                const a = seen.get(id), evidenceId = a?.evidenceId ?? null;
                return { id, status: a?.status ?? 'Not Run', evidenceId, evidenceDigest: evidenceId ? local.get(evidenceId) ?? null : null, ...(a?.detail ? { detail: { ...a.detail } } : {}) };
            }) });
    }
    const lane = (id) => rows.filter(r => r.lane === id).every(r => r.gate === 'passed') ? 'passed' : 'blocked';
    const business = lane('business'), ui = lane('ui');
    return { version: 1, batchId: frozen.batchId, context: frozen.context, admissionDigest: independentPin,
        gate: { business, ui, combined: business === 'passed' && ui === 'passed' ? 'passed' : 'blocked' }, rows };
}
