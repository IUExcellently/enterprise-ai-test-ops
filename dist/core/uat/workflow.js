// UAT 记录独立于原生执行：这里的状态投影不会写回 SIT Run 或门禁。
import { createHash, createPublicKey, verify } from 'node:crypto';
import { isValidAssetId, parseAssetBytes } from '../assets/index.js';
const invalid = () => { throw new Error('UAT 验收材料、流程或签名无效'); };
const stateMap = { pending: 'Not Run', active: 'Not Run', passed: 'Passed', failed: 'Failed', blocked: 'Blocked',
    deferred: 'Not Run', 'not-applicable': 'Skipped', retest: 'Not Run' };
const transitions = {
    pending: ['active', 'blocked', 'deferred', 'not-applicable'], active: ['passed', 'failed', 'blocked', 'deferred', 'not-applicable'],
    passed: ['retest'], failed: ['retest'], blocked: ['retest', 'deferred'], deferred: ['retest'], 'not-applicable': ['retest'], retest: ['active', 'blocked', 'deferred'],
};
function object(v, keys) {
    if (!v || typeof v !== 'object' || Array.isArray(v))
        return invalid();
    const r = v, fields = keys.split(' ');
    if (Object.keys(r).length !== fields.length || !fields.every(k => Object.hasOwn(r, k)))
        return invalid();
    return r;
}
function str(v, max = 256) {
    if (typeof v !== 'string' || !v.trim() || v.trim() !== v || v.length > max || [...v].some(c => c.charCodeAt(0) < 32))
        return invalid();
    return v;
}
function id(v) { const s = str(v, 64); if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s))
    return invalid(); return s; }
function list(v, max = 256) { if (!Array.isArray(v) || v.length > max)
    return invalid(); return v; }
function unique(values) { if (new Set(values).size !== values.length)
    return invalid(); return values; }
function stamp(v) { const s = str(v, 24); const t = Date.parse(s); if (!Number.isFinite(t) || new Date(t).toISOString() !== s)
    return invalid(); return s; }
function select(v, allowed) { const s = str(v); return allowed.includes(s) ? s : invalid(); }
function ref(v, k) { const s = id(v); if (!isValidAssetId(k, s))
    return invalid(); return s; }
function digest(v) { if (typeof v !== 'string' || !/^sha256:[a-f0-9]{64}$/.test(v))
    return invalid(); return v; }
/** 信任锚必须由调用方在待审 JSON 之外提供，私钥不进入工具。只核验签名，不认定自然人身份、发布授权或 SIT 状态。 */
export function readUatReport(bytes, trust, now = Date.now()) {
    if (bytes.length > 128 * 1024 || !Number.isFinite(now))
        return invalid();
    const p = parseAssetBytes(bytes, 'uat.json', 'json');
    if (!p.ok)
        return invalid();
    const r = object(p.value, 'kind project version environment owner deadline scope exclusions items issues exceptions signoff');
    if (r.kind !== 'testops.uat.v1')
        return invalid();
    const project = id(r.project), version = str(r.version, 64), environment = id(r.environment), owner = id(r.owner), deadline = stamp(r.deadline);
    const scope = str(r.scope), exclusions = list(r.exclusions, 64).map(v => str(v));
    const items = list(r.items, 128).map(v => {
        const x = object(v, 'caseId criterionId requirementId module role precondition sitRunIds history');
        const caseId = ref(x.caseId, 'TestCase'), criterionId = ref(x.criterionId, 'AcceptanceCriterion'), requirementId = ref(x.requirementId, 'Requirement');
        const module = id(x.module), role = id(x.role), precondition = str(x.precondition);
        const sitRunIds = unique(list(x.sitRunIds, 32).map(t => ref(t, 'TestRun')));
        let state = 'pending', last = -Infinity;
        const history = list(x.history, 64).map(e => {
            const ev = object(e, 'state reviewer at basis');
            const next = select(ev.state, Object.keys(stateMap));
            const reviewer = id(ev.reviewer), at = stamp(ev.at), time = Date.parse(at), basis = str(ev.basis);
            if (!transitions[state].includes(next) || time <= last || time > now || reviewer !== owner)
                return invalid();
            last = time;
            state = next;
            return { state: next, reviewer, at, basis };
        });
        const manualState = history.at(-1)?.state ?? 'pending';
        return { caseId, criterionId, requirementId, module, role, precondition, sitRunIds, history, manualState, projection: stateMap[manualState] };
    });
    if (!items.length)
        return invalid();
    const cases = unique(items.map(x => x.caseId));
    const issues = list(r.issues, 128).map(v => {
        const x = object(v, 'id caseId category status basis');
        const caseId = ref(x.caseId, 'TestCase');
        if (!cases.includes(caseId))
            return invalid();
        return { id: id(x.id), caseId, category: select(x.category, ['functional', 'ui', 'api', 'security', 'expectation', 'manual']),
            status: select(x.status, ['open', 'resolved']), basis: str(x.basis) };
    });
    unique(issues.map(i => i.id));
    const exceptions = list(r.exceptions, 128).map(v => {
        const x = object(v, 'issueId owner condition');
        const issueId = id(x.issueId);
        if (!issues.some(i => i.id === issueId && i.status === 'open'))
            return invalid();
        return { issueId, owner: id(x.owner), condition: str(x.condition) };
    });
    unique(exceptions.map(e => e.issueId));
    const open = issues.filter(i => i.status === 'open');
    const signoff = r.signoff === null ? null : (() => {
        const s = object(r.signoff, 'decision reviewer at reviewId basis');
        const decision = select(s.decision, ['accepted', 'rejected', 'conditional', 'deferred']), reviewer = id(s.reviewer), at = stamp(s.at);
        if (reviewer !== owner || Date.parse(at) > now || items.some(i => i.history.some(e => e.at > at)))
            return invalid();
        if (decision === 'accepted' && (open.length || items.some(i => i.manualState !== 'passed')))
            return invalid();
        if (decision === 'conditional' && (!exceptions.length || open.some(i => !exceptions.some(e => e.issueId === i.id)) ||
            items.some(i => i.manualState !== 'passed' && (!(i.manualState === 'failed' || i.manualState === 'not-applicable') || !open.some(j => j.caseId === i.caseId)))))
            return invalid();
        return { decision, reviewer, at, reviewId: id(s.reviewId), basis: str(s.basis) };
    })();
    let verified = false;
    if (trust) {
        if (!signoff || trust.reviewer !== owner || !/^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----$/.test(trust.publicKeyPem.trim()) || trust.publicKeyPem.length > 256)
            return invalid();
        const key = createPublicKey(trust.publicKeyPem), sig = Buffer.from(trust.signature, 'base64');
        if (key.asymmetricKeyType !== 'ed25519' || sig.length !== 64 || sig.toString('base64') !== trust.signature || !verify(null, bytes, key, sig))
            return invalid();
        verified = true;
    }
    return { kind: 'testops.uat-report.v1', project, version, environment, owner, scope, deadline, exclusions,
        bindingDigest: digest('sha256:' + createHash('sha256').update(bytes).digest('hex')), items, issues, exceptions,
        outstanding: items.filter(i => i.manualState !== 'passed').map(i => i.caseId), openIssues: open.map(i => i.id),
        recordTrust: verified ? 'reviewer-key-verified' : 'unverified-draft', proposedSignoff: signoff, businessDecision: verified ? signoff.decision : 'not-signed',
        sitReferences: 'not-independently-verified', sitGate: 'not-recomputed', releaseDecision: 'not-assessed' };
}
