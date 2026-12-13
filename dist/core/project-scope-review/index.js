import { createHash, verify } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
const domain = 'ai-testops:project-explorer:scope-review:v1';
const safeOps = ['observe', 'navigate', 'search', 'filter', 'paginate', 'open-detail', 'select', 'assert', 'read-contract', 'compare-layout'];
const neverOps = ['send', 'submit', 'create', 'update', 'delete', 'approve', 'pay', 'dispatch', 'upload', 'security-probe'];
const media = ['structured-observation', 'failure-screenshot', 'success-screenshot'];
const required = ['includedCases', 'excludedCases', 'roles', 'targets', 'operations', 'forbiddenOperations', 'stopConditions', 'evidence', 'maxOperations', 'maxDurationMs'];
const facets = ['moduleIds', 'pageIds', 'priorities', 'testTypes', 'accountRefs', 'devices', 'apiRefs'];
const reject = () => { throw Error('project-scope-review-rejected'); };
const hash = (v) => 'sha256:' + createHash('sha256').update(canonicalJson(v)).digest('hex');
const digest = (v) => typeof v === 'string' && /^sha256:[0-9a-f]{64}$/u.test(v) ? v : reject();
const id = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u.test(v) ? v : reject();
const bounded = (v, max) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= max ? v : reject();
function record(v, keys, optional = []) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || !keys.every(k => Object.hasOwn(v, k)) ||
        Object.keys(v).some(k => !keys.includes(k) && !optional.includes(k)))
        return reject();
    return v;
}
function ids(v, max = 128, min = 0, enumeration) {
    if (!Array.isArray(v) || v.length < min || v.length > max)
        return reject();
    const list = v.map(x => id(x));
    if (new Set(list).size !== list.length || enumeration && list.some(x => !enumeration.includes(x)))
        return reject();
    return list.sort();
}
function limitFacets(v) {
    return Object.fromEntries(facets.map(k => [k, ids(v[k] ?? [], 128)]));
}
export function prepareProjectScope(packetDigest, knownCaseIds, selection) {
    const packet = digest(packetDigest), known = ids(knownCaseIds, 320, 1), v = record(selection, required, facets);
    const includedCases = ids(v.includedCases, 320), excludedCases = ids(v.excludedCases, 320);
    if (includedCases.some(c => excludedCases.includes(c)) ||
        canonicalJson([...includedCases, ...excludedCases].sort()) !== canonicalJson(known))
        return reject();
    const operations = ids(v.operations, 32, 0, safeOps), forbidden = ids(v.forbiddenOperations, 48, 0, [...safeOps, ...neverOps]);
    if (operations.some(o => forbidden.includes(o)))
        return reject();
    const scope = { includedCases, excludedCases, roles: ids(v.roles, 32), targets: ids(v.targets, 32),
        operations, forbiddenOperations: [...new Set([...forbidden, ...neverOps])].sort(),
        stopConditions: ids(v.stopConditions, 32, 1), evidence: ids(v.evidence, media.length, 0, media),
        maxOperations: bounded(v.maxOperations, 10000), maxDurationMs: bounded(v.maxDurationMs, 3600000), ...limitFacets(v) };
    if (includedCases.length && (!scope.roles.length || !scope.targets.length || !operations.length))
        return reject();
    const body = { domain, packetDigest: packet, knownCaseIds: known, scope };
    return { ...body, scopeDigest: hash(body), stage: 'D', authorization: 'not-granted' };
}
const purpose = 'ai-testops-project-scope-D-only-v1';
/** 只产生供独立人工审签者核对的材料，绝不提供签名或项目内信任设置。 */
export function projectScopeReviewMessage(prepared, reviewerId, issuedAtMs, expiresAtMs, nonce) {
    if (!Number.isSafeInteger(issuedAtMs) || issuedAtMs < 0 || !Number.isSafeInteger(expiresAtMs) ||
        expiresAtMs <= issuedAtMs || expiresAtMs - issuedAtMs > 86400000 || typeof nonce !== 'string' || !/^[a-f0-9]{32}$/u.test(nonce))
        return reject();
    const recomputed = prepareProjectScope(prepared.packetDigest, prepared.knownCaseIds, prepared.scope);
    if (prepared.scopeDigest !== recomputed.scopeDigest || prepared.domain !== domain || prepared.stage !== 'D' || prepared.authorization !== 'not-granted')
        return reject();
    return { purpose, reviewerId: id(reviewerId), packetDigest: recomputed.packetDigest, scopeDigest: recomputed.scopeDigest, issuedAtMs, expiresAtMs, nonce };
}
/** trust 必须来自宿主独立受信配置，不可由项目文件、提案或回执选择。 */
export function verifyProjectScopeReview(prepared, receipt, trust, now) {
    if (!(receipt instanceof Uint8Array) || receipt.length > 4096 || !Number.isSafeInteger(now) || now < 0 ||
        trust.key.type !== 'public' || trust.key.asymmetricKeyType !== 'ed25519')
        return reject();
    const parsed = parseAssetBytes(receipt, 'project-scope-review.json', 'json');
    if (!parsed.ok)
        return reject();
    const r = record(parsed.value, ['purpose', 'reviewerId', 'packetDigest', 'scopeDigest', 'issuedAtMs', 'expiresAtMs', 'nonce', 'signature']);
    if (typeof r.issuedAtMs !== 'number' || typeof r.expiresAtMs !== 'number' || typeof r.nonce !== 'string' ||
        typeof r.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/u.test(r.signature))
        return reject();
    const signed = projectScopeReviewMessage(prepared, trust.reviewerId, r.issuedAtMs, r.expiresAtMs, r.nonce);
    const { signature, ...unsigned } = r;
    const bytes = Buffer.from(signature, 'base64url');
    if (now < signed.issuedAtMs || now >= signed.expiresAtMs || canonicalJson(unsigned) !== canonicalJson(signed) ||
        bytes.toString('base64url') !== signature || !verify(null, Buffer.from(canonicalJson(signed)), trust.key, bytes))
        return reject();
    return { stage: 'D', scopeReview: 'verified', scopeDigest: signed.scopeDigest, reviewerId: signed.reviewerId,
        receiptDigest: hash(r), expiresAtMs: signed.expiresAtMs, executionAuthorization: 'not-granted', evidenceAuthorization: 'not-granted' };
}
/** 仅交接已审核范围的更小子集。停止条件必须完全保留，脚本本身仍要独立审阅。 */
export function bindProjectScopeHandoff(prepared, receipt, trust, plan, now) {
    const review = verifyProjectScopeReview(prepared, receipt, trust, now);
    const p = record(plan, ['packetDigest', 'scopeDigest', 'planDigest', 'scriptDigest', 'caseIds', 'roles', 'targets', 'operations',
        'evidence', 'stopConditions', 'maxOperations', 'maxDurationMs'], facets);
    if (digest(p.packetDigest) !== prepared.packetDigest || digest(p.scopeDigest) !== review.scopeDigest)
        return reject();
    const sub = (v, allowed, min = 0) => {
        const a = ids(v, 320, min);
        if (a.some(x => !allowed.includes(x)))
            return reject();
        return a;
    };
    const s = prepareProjectScope(prepared.packetDigest, prepared.knownCaseIds, prepared.scope).scope, stopConditions = ids(p.stopConditions, 32, 1);
    if (canonicalJson(stopConditions) !== canonicalJson(s.stopConditions))
        return reject();
    const boundaries = { caseIds: sub(p.caseIds, s.includedCases, 1), roles: sub(p.roles, s.roles, 1), targets: sub(p.targets, s.targets, 1),
        operations: sub(p.operations, s.operations, 1), evidence: sub(p.evidence, s.evidence), stopConditions,
        maxOperations: bounded(p.maxOperations, s.maxOperations), maxDurationMs: bounded(p.maxDurationMs, s.maxDurationMs),
        ...Object.fromEntries(facets.map(k => [k, sub(p[k] ?? [], s[k], s[k].length ? 1 : 0)])) };
    const binding = { purpose: 'project-scope-stage-E-handoff-v1', scopeDigest: review.scopeDigest, receiptDigest: review.receiptDigest,
        packetDigest: prepared.packetDigest, planDigest: digest(p.planDigest), scriptDigest: digest(p.scriptDigest), boundaries };
    return { binding, handoffDigest: hash(binding), stage: 'E', admission: 'review-required', executed: false,
        executionAuthorization: 'not-granted', evidenceAuthorization: 'not-granted' };
}
