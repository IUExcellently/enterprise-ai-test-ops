import { createHash, createPublicKey } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { bindBusinessExpectation } from './business-expectations.js';
const reject = (reason) => { throw Error('expectation-merge-' + reason); };
const sha = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
// 私有对象身份及完整快照摘要只证明本进程重算过，不构成阶段授权。
const recomputed = new WeakMap();
export function isRecomputedExpectationMerge(value) {
    if (!value || typeof value !== 'object' || !recomputed.has(value))
        return false;
    try {
        return recomputed.get(value) === sha(canonicalJson(value));
    }
    catch {
        return false;
    }
}
/** 只从原始材料和独立指定的公钥、链头重建；不消费已投影的视图。 */
export function mergeBusinessExpectations(packet, input, now) {
    if (!Array.isArray(input) || !input.length || input.length > 64 || !Number.isSafeInteger(now) || now < 0)
        return reject('budget');
    if (sha(canonicalJson({ version: 1, kind: 'packet', data: packet.data }) + '\n') !== packet.id)
        return reject('packet-digest');
    const proofs = Array.from(input, (p) => {
        if (!p || Object.keys(p).sort().join(' ') !== 'asset head history trust' || typeof p.head !== 'string')
            return reject('proof');
        const view = bindBusinessExpectation(p.asset, packet, p.history, p.trust, now, p.head);
        const asset = p.asset;
        const steps = view.caseDraft.steps;
        const expected = steps.find(s => s.id === view.source.stepId)?.expected;
        if (typeof expected !== 'string')
            return reject('step');
        const keyFingerprint = sha(createPublicKey(p.trust.publicKeyPem).export({ format: 'der', type: 'spki' }));
        const obs = view.originalObservation;
        const context = { projectId: asset.projectId, moduleId: asset.moduleId, featureId: asset.featureId, packetId: packet.id,
            caseAssetId: view.source.caseAssetId, baseCaseDigest: view.source.caseDigest, baseVersion: view.source.caseVersion,
            roleId: obs.roleId, viewportId: obs.viewportId, targetId: obs.targetId };
        const binding = { stepId: view.source.stepId, stepAction: view.source.stepAction, expectationId: view.expectationId,
            expectationAssetDigest: view.expectationAssetDigest, revision: view.revision, headDigest: view.headDigest,
            reviewerId: p.trust.reviewerId, keyFingerprint, expected, originalObservation: obs };
        return { context, binding, view };
    });
    const first = proofs[0];
    const records = new Map(), byStep = new Map(), byReviewer = new Map();
    for (const { context, binding: b } of proofs) {
        if (canonicalJson(context) !== canonicalJson(first.context))
            return reject('context-conflict');
        const old = records.get(b.expectationId);
        if (old && canonicalJson(old) !== canonicalJson(b))
            return reject('expectation-conflict');
        if (byReviewer.has(b.reviewerId) && byReviewer.get(b.reviewerId) !== b.keyFingerprint)
            return reject('reviewer-conflict');
        if (byStep.has(b.stepId) && byStep.get(b.stepId) !== b.expected)
            return reject('step-conflict');
        records.set(b.expectationId, b);
        byReviewer.set(b.reviewerId, b.keyFingerprint);
        byStep.set(b.stepId, b.expected);
    }
    const bindings = [...records.values()].sort((a, b) => compare(a.stepId, b.stepId) || compare(a.expectationId, b.expectationId));
    const caseDraft = structuredClone(first.view.caseDraft);
    const missingStepIds = [];
    for (const step of caseDraft.steps) {
        const stepId = step.id;
        if (byStep.has(stepId))
            step.expected = byStep.get(stepId);
        else
            missingStepIds.push(stepId);
    }
    const output = { kind: 'merged-assertion-draft', version: 1, ...first.context, caseDraft, bindings, missingStepIds,
        reviewStatus: 'draft-only', trust: 'operator-supplied-key', productionTrustEstablished: false, scopeAuthorization: 'not-granted',
        planAdmission: 'not-granted', executionAuthorization: 'not-granted', evidenceAuthorization: 'not-granted', executed: 0, passed: 0 };
    const result = { ...output, mergeDigest: sha(canonicalJson(output)), verifiedAtMs: now };
    recomputed.set(result, sha(canonicalJson(result)));
    return result;
}
