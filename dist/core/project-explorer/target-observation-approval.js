import { createHash, verify } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { explicitScopePublicTrust } from '../project-scope-review/detached.js';
import { prepareTargetReview } from './target-review.js';
const reject = () => { throw Error('target-observation-approval-rejected'); };
const object = (v, keys) => {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).length !== keys.length || keys.some(k => !Object.hasOwn(v, k)))
        return reject();
    return v;
};
const budget = (v, max) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= max ? v : reject();
const noRuntime = { status: 'blocked-no-transport', networkRequests: 0, executionAuthorized: false,
    evidenceAuthorized: false, productionTrustEstablished: false, grantConsumed: false };
const purpose = 'ai-testops:target-observation-approval:v1';
/** 规范化原始提案与所有边界，然后构造待签字节；此函数不读取密钥，不签名。 */
export function prepareTargetObservationApproval(reviewInput, policy, reviewerId, issuedAtMs, expiresAtMs, nonce) {
    const review = prepareTargetReview(reviewInput);
    const limits = object(policy, ['maxPages', 'maxStates', 'maxOperations']);
    if (typeof reviewerId !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/u.test(reviewerId) || /\s/u.test(reviewerId) ||
        typeof nonce !== 'string' || nonce.length !== 32 || !/^[a-f0-9]{32}$/u.test(nonce) ||
        !Number.isSafeInteger(issuedAtMs) || !Number.isSafeInteger(expiresAtMs) || issuedAtMs < Date.parse(review.validFrom) ||
        expiresAtMs > Date.parse(review.validUntil) || expiresAtMs <= issuedAtMs || expiresAtMs - issuedAtMs > 15 * 60 * 1000)
        return reject();
    const scope = { reviewDigest: review.reviewDigest, targetScopeDigest: review.targetScopeDigest, projectId: review.projectId,
        sessionId: review.sessionId, roleId: review.roleId, entry: review.target.entry, origin: review.target.origin,
        assetOrigins: review.target.assetOrigins, apiOrigins: review.target.apiOrigins,
        maxRequests: review.target.maxRequests, maxResponseBytes: review.target.maxResponseBytes, maxTotalBytes: review.maxTotalBytes,
        maxDurationMs: review.maxDurationMs, maxPages: budget(limits.maxPages, 64), maxStates: budget(limits.maxStates, 128),
        maxOperations: budget(limits.maxOperations, 256), allowedActions: ['observe-only'], observationKinds: ['public-structure'],
        forbiddenActions: ['navigate', 'input', 'submit', 'upload', 'download', 'write', 'collect-evidence'],
        stopConditions: ['scope-drift', 'auth-required', 'budget-exhausted', 'grant-expired', 'unknown-side-effect'] };
    const message = { version: 1, purpose, scopeDigest: 'sha256:' + createHash('sha256').update(canonicalJson(scope)).digest('hex'),
        reviewerId, issuedAtMs, expiresAtMs, nonce };
    const signingBytesBase64 = Buffer.from(canonicalJson(message)).toString('base64');
    const reviewText = ['目标只读观察范围审签；不授权传输、执行或采证。', '审核范围：' + canonicalJson(scope),
        '签署消息：' + canonicalJson(message)].join('\n');
    return { scope, message, signingBytesBase64, reviewText, reviewStatus: 'unsigned-proposal', ...noRuntime };
}
/** 只复核提交的回执；不连接网站，不消费 nonce，不建立会话，也不建立生产信任。 */
export function verifyTargetObservationApproval(reviewInput, policy, receipt, trust, now) {
    const r = object(receipt, ['version', 'purpose', 'scopeDigest', 'reviewerId', 'issuedAtMs', 'expiresAtMs', 'nonce', 'signature']);
    if (!trust || r.reviewerId !== trust.reviewerId || typeof r.issuedAtMs !== 'number' || typeof r.expiresAtMs !== 'number' ||
        !Number.isSafeInteger(now) || now < r.issuedAtMs || now >= r.expiresAtMs || typeof r.nonce !== 'string' ||
        typeof r.signature !== 'string' || r.signature.length !== 86 || !/^[A-Za-z0-9_-]{86}$/u.test(r.signature))
        return reject();
    const expected = prepareTargetObservationApproval(reviewInput, policy, trust.reviewerId, r.issuedAtMs, r.expiresAtMs, r.nonce);
    const { signature, ...submitted } = r;
    const bytes = Buffer.from(signature, 'base64url');
    if (canonicalJson(expected.message) !== canonicalJson(submitted) || bytes.toString('base64url') !== signature ||
        !verify(null, Buffer.from(expected.signingBytesBase64, 'base64'), explicitScopePublicTrust(trust).key, bytes))
        return reject();
    return { scope: expected.scope, message: expected.message, reviewStatus: 'verified-observation-scope',
        trust: 'operator-supplied-key', verifiedAtMs: now, ...noRuntime };
}
