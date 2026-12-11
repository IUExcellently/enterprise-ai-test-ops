import { createHash, verify } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { explicitScopePublicTrust } from '../project-scope-review/detached.js';
import { prepareObservedInteractionDrafts } from './observed-interaction-drafts.js';
const purpose = 'ai-testops:project-explorer:business-expectation-review:v1';
const denied = { scopeAuthorization: 'not-granted', planAdmission: 'not-granted', executionAuthorization: 'not-granted',
    evidenceAuthorization: 'not-granted', executed: 0, passed: 0 };
const reject = () => { throw Error('business-expectation-rejected'); };
function object(v, fields) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join(' ') !== fields.split(' ').sort().join(' '))
        return reject();
    return v;
}
const hash = (v) => 'sha256:' + createHash('sha256').update(canonicalJson(v)).digest('hex');
const id = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u.test(v) ? v : reject();
const digest = (v) => typeof v === 'string' && /^sha256:[a-f0-9]{64}$/u.test(v) ? v : reject();
const integer = (v) => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : reject();
const text = (v) => typeof v === 'string' && v.trim() === v && v.length > 0 && v.length <= 1024 && ![...v].some(c => { const n = c.codePointAt(0); return n < 32 || (n >= 127 && n <= 159) || (n >= 0x2028 && n <= 0x202e) || (n >= 0x2066 && n <= 0x2069); }) ? v : reject();
const ids = (v) => Array.isArray(v) && v.length <= 32 && new Set(v).size === v.length ? v.map(id) : reject();
const actions = ['confirm', 'modify', 'reject', 'defer', 'requirement', 'characterize'];
function decision(v) {
    const d = object(v, 'action text sourceRef');
    if (!actions.includes(d.action))
        return reject();
    return { action: d.action, text: text(d.text), sourceRef: d.action === 'requirement' ? digest(d.sourceRef) :
            typeof d.sourceRef === 'string' && d.sourceRef.startsWith('sha256:') ? digest(d.sourceRef) : id(d.sourceRef) };
}
/** 调用者先经内容寻址读回图并核验检查点；锁定实际边，不允许宿主自己指定观测内容。 */
export function prepareBusinessExpectation(checkpoint, artifactId, grouping, input) {
    const i = object(input, 'expectationId projectId caseId moduleId featureId edgeIndex inference');
    const moduleId = id(i.moduleId), featureId = id(i.featureId), edgeIndex = integer(i.edgeIndex);
    const draft = prepareObservedInteractionDrafts(checkpoint, digest(artifactId), grouping);
    const c = draft.features.find(f => f.moduleId === moduleId && f.featureId === featureId)?.candidates.find(v => v.source.edgeIndex === edgeIndex);
    const start = checkpoint.states.find(v => v.stateId === c?.source.from);
    if (!c || !start)
        return reject();
    const anchor = { targetId: checkpoint.targetId, routeId: start.routeId, roleId: start.roleId, viewportId: start.viewportId, ...c.source };
    const body = { kind: 'business-expectation', version: 1, expectationId: id(i.expectationId), projectId: id(i.projectId), caseId: id(i.caseId),
        moduleId, featureId, originalObservation: anchor, originalInference: text(i.inference), sourceTrust: 'unattested-observation', initialStatus: 'pending' };
    return { ...body, assetDigest: hash(body) };
}
function validated(v) {
    const b = object(v, 'kind version expectationId projectId caseId moduleId featureId originalObservation originalInference sourceTrust initialStatus assetDigest');
    if (b.kind !== 'business-expectation' || b.version !== 1 || b.sourceTrust !== 'unattested-observation' || b.initialStatus !== 'pending')
        return reject();
    const o = object(b.originalObservation, 'targetId routeId roleId viewportId edgeIndex from to controlId action observedChange sourceDigest change');
    const delta = object(o.change, 'addedControls removedControls addedFacets removedFacets');
    if (typeof o.action !== 'string' || typeof o.observedChange !== 'string' || !['inspect', 'navigate', 'expand-disclosure', 'collapse-disclosure', 'choose-option'].includes(o.action) ||
        !['route-changed', 'structure-changed', 'no-observed-change'].includes(o.observedChange))
        return reject();
    const originalObservation = { targetId: id(o.targetId), routeId: id(o.routeId), roleId: id(o.roleId), viewportId: id(o.viewportId), edgeIndex: integer(o.edgeIndex),
        from: digest(o.from), to: digest(o.to), controlId: id(o.controlId), action: o.action, observedChange: o.observedChange, sourceDigest: digest(o.sourceDigest),
        change: { addedControls: ids(delta.addedControls), removedControls: ids(delta.removedControls), addedFacets: ids(delta.addedFacets), removedFacets: ids(delta.removedFacets) } };
    const body = { kind: b.kind, version: b.version, expectationId: id(b.expectationId), projectId: id(b.projectId), caseId: id(b.caseId),
        moduleId: id(b.moduleId), featureId: id(b.featureId), originalObservation, originalInference: text(b.originalInference), sourceTrust: b.sourceTrust, initialStatus: b.initialStatus };
    const assetDigest = hash(body);
    if (assetDigest !== b.assetDigest)
        return reject();
    return { ...body, assetDigest };
}
function messageFor(a, revision, parent, d, reviewer, issued, expires, n) {
    const issuedAtMs = integer(issued), expiresAtMs = integer(expires);
    if (expiresAtMs <= issuedAtMs || expiresAtMs - issuedAtMs > 86400000 || typeof n !== 'string' || !/^[a-f0-9]{32}$/u.test(n))
        return reject();
    return { purpose, assetDigest: a.assetDigest, revision, parentDigest: parent, decisionDigest: hash(d), reviewerId: id(reviewer), issuedAtMs, expiresAtMs, nonce: n };
}
function walk(a, h, trust, clock) {
    if (!Array.isArray(h) || h.length > 64 || Object.keys(h).length !== h.length)
        return reject();
    const key = trust ? explicitScopePublicTrust(trust).key : undefined, now = trust ? integer(clock) : 0;
    let parent = a.assetDigest, expectedText = a.originalInference, state = 'pending', lastIssued = -1;
    const seen = new Set();
    const revisions = h.map((raw, index) => {
        const entry = object(raw, 'decision receipt'), d = decision(entry.decision);
        const r = object(entry.receipt, 'purpose assetDigest revision parentDigest decisionDigest reviewerId issuedAtMs expiresAtMs nonce signature');
        const { signature, ...unsigned } = r;
        const m = messageFor(a, index + 1, parent, d, r.reviewerId, r.issuedAtMs, r.expiresAtMs, r.nonce);
        if (typeof signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/u.test(signature) || canonicalJson(m) !== canonicalJson(unsigned) ||
            lastIssued > m.issuedAtMs || seen.has(m.nonce) || (d.action === 'confirm' && d.text !== expectedText))
            return reject();
        const bytes = Buffer.from(signature, 'base64url');
        if (bytes.toString('base64url') !== signature)
            return reject();
        // 未接可信外部时间戳与归档链头，保守要求整条签署链均在当前时间窗内。
        if (trust && (!key || m.reviewerId !== trust.reviewerId || now < m.issuedAtMs || now >= m.expiresAtMs ||
            !verify(null, Buffer.from(canonicalJson(m)), key, bytes)))
            return reject();
        if (['modify', 'requirement', 'characterize'].includes(d.action))
            expectedText = d.text;
        state = ({ confirm: 'confirmed', modify: 'modified-confirmed', reject: 'rejected', defer: 'deferred', requirement: 'requirement-linked', characterize: 'characterization-only' })[d.action];
        seen.add(m.nonce);
        lastIssued = m.issuedAtMs;
        parent = hash({ message: m, signature });
        return { revision: m.revision, reviewerId: m.reviewerId, reviewedAtMs: m.issuedAtMs, decision: d, status: state, revisionDigest: parent };
    });
    return { parent, expectedText, state, lastIssued, seen, revisions };
}
/** 签名材料不含私钥；旧回执在此只重建顺序，不宣称已验签。 */
export function prepareExpectationReview(asset, history, nextDecision, reviewerId, issuedAtMs, expiresAtMs, nonce) {
    const a = validated(asset), h = walk(a, history), d = decision(nextDecision);
    if (h.revisions.length >= 64 || h.lastIssued > issuedAtMs || h.seen.has(nonce) || (d.action === 'confirm' && d.text !== h.expectedText))
        return reject();
    const message = messageFor(a, h.revisions.length + 1, h.parent, d, reviewerId, issuedAtMs, expiresAtMs, nonce);
    const reviewText = ['仅审核业务预期，不批准范围、执行或采证。', '项目／模块／用例：' + [a.projectId, a.moduleId, a.caseId].join(' / '),
        '原始观测（来源未认证）：' + canonicalJson(a.originalObservation), '原始推断：' + a.originalInference,
        '此前提交的审核记录（此步骤未验签）：' + canonicalJson(h.revisions), '本次决定：' + canonicalJson(d), '签署消息：' + canonicalJson(message)].join('\n');
    return { message, signingBytesBase64: Buffer.from(canonicalJson(message)).toString('base64'), reviewText, historyVerification: 'not-performed', ...denied };
}
/** 信任公钥必须来自审核材料以外；确认特征基准、拒绝或暂缓不构成正式业务预期。 */
export function verifyExpectationHistory(asset, history, trust, now, expectedHeadDigest) {
    const a = validated(asset);
    id(trust.reviewerId);
    const h = walk(a, history, trust, now);
    if (expectedHeadDigest !== undefined && digest(expectedHeadDigest) !== h.parent)
        return reject();
    return { asset: a, revision: h.revisions.length, headDigest: h.parent, status: h.state, expectationText: h.expectedText, revisions: h.revisions,
        confirmedBusinessExpectation: ['confirmed', 'modified-confirmed'].includes(h.state), historyVerification: h.revisions.length ? 'verified' : 'no-receipts',
        scopeOfVerification: 'provided-chain-only', independentHeadMatched: expectedHeadDigest !== undefined, ...denied };
}
