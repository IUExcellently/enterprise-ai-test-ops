import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
const MAX_BYTES = 4096;
const MAX_VALIDITY = 60 * 60 * 1000;
const reject = () => { throw new Error('web-approval-unverified'); };
function utc(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(v))
        return reject();
    const t = Date.parse(v);
    if (!Number.isFinite(t) || new Date(t).toISOString() !== v)
        return reject();
    return t;
}
function approvedScope(b) {
    return { target: b.target, executionDigest: b.executionDigest, reviewDigest: b.reviewDigest, caseRef: b.caseRef, gateRef: b.gateRef,
        configurations: b.configurations, budget: b.budget, evidence: b.evidence, evidencePolicyDigest: b.evidencePolicyDigest, actorApprovedOperations: b.actorApprovedOperations };
}
/**
 * 只校验可信审批端点交来的字节并给出一个轮次键，不签发审批、不验证人的身份。
 * 生产调用者必须先证明来源可信，并在实际启动前原子消费 roundKey，审查结果/本地自报 JSON 不构成授权。
 */
export function verifyWebRoundApproval(input) {
    const { binding, approvalBytes, round, now, fixtureDigest, destinationDigest } = input;
    if (!Number.isSafeInteger(round) || round < 1 || round > binding.budget.rounds ||
        !Number.isSafeInteger(now) || now < 0 || approvalBytes.byteLength > MAX_BYTES)
        return reject();
    const data = parseAssetBytes(approvalBytes, 'web-approval.json', 'json');
    if (!data.ok || data.value === null || typeof data.value !== 'object' || Array.isArray(data.value))
        return reject();
    const value = data.value;
    if (Object.keys(value).sort().join(',') !== 'approvalId,approvedAt,destinationDigest,expiresAt,fixtureDigest,scope,version' || value.version !== 1 ||
        !/^sha256:[0-9a-f]{64}$/u.test(fixtureDigest) || !/^sha256:[0-9a-f]{64}$/u.test(destinationDigest) ||
        value.fixtureDigest !== fixtureDigest || value.destinationDigest !== destinationDigest ||
        typeof value.approvalId !== 'string' || !/^[a-z0-9]{20,64}$/u.test(value.approvalId))
        return reject();
    const started = utc(value.approvedAt), expired = utc(value.expiresAt);
    if (started > now || expired <= now || expired - started > MAX_VALIDITY ||
        canonicalJson(value.scope) !== canonicalJson(approvedScope(binding)))
        return reject();
    return { roundKey: value.approvalId + '-r' + round, round, expiresAt: new Date(expired).toISOString(),
        receiptVerified: true, sourceAuthorityVerified: false, executionAuthorized: false };
}
