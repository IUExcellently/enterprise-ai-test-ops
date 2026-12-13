import { parseWorkorderV7 } from './workorder-v7.js';
import { parseReviewedV6 } from './bounded-v6.js';
import { createHash, createPublicKey, verify } from 'node:crypto';
import { parsePersonnelOperations, validAssertionValue, sameAssertionValue } from './personnel-v5.js';
import { acceptsBooleanPredicate, parseOrderedOperations } from './declarative-operations.js';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
import { isRecomputedExpectationMerge } from './expectation-merge.js';
const fail = (why) => { throw Error('assertion-semantics-' + why); };
const sha = (value) => 'sha256:' + createHash('sha256').update(value).digest('hex');
function obj(v, keys) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join(' ') !== keys.split(' ').sort().join(' '))
        return fail('shape');
    return v;
}
const id = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(v);
const desc = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max && !/[\p{Cc}]/u.test(v);
const produced = new WeakMap();
export function isVerifiedAssertionSemantics(value) {
    if (!value || typeof value !== 'object' || !produced.has(value))
        return false;
    try {
        return produced.get(value) === sha(canonicalJson(value));
    }
    catch {
        return false;
    }
}
/** 绑定原始计划字节及逐断言人工解释，绝不自行推定自然语言语义等价。 */
export function prepareAssertionSemantics(merge, planBytes, mapping, reviewerId, issuedAtMs, expiresAtMs, nonce) {
    if (!isRecomputedExpectationMerge(merge) || !id(reviewerId) || !Number.isSafeInteger(issuedAtMs) || issuedAtMs < 0 ||
        !Number.isSafeInteger(expiresAtMs) || expiresAtMs <= issuedAtMs || expiresAtMs - issuedAtMs > 86400000 || !/^[a-f0-9]{32}$/.test(nonce))
        return fail('context');
    if (!(planBytes instanceof Uint8Array) || planBytes.length > 65536)
        return fail('plan-budget');
    const parsed = parseAssetBytes(planBytes, 'plan.json', 'json');
    if (!parsed.ok)
        return fail('plan-json');
    const version = parsed.value?.version;
    const ordered = version === 3 || version === 4 || version === 5 || version === 6 || version === 7;
    const p = obj(parsed.value, (ordered ? 'operations ' : '') + 'version packetId mergeDigest caseId caseVersion roleId targetId viewportId maxDurationMs maxOperations evidence stopConditions assertions');
    if ((p.version !== 2 && !ordered) || p.packetId !== merge.packetId || p.mergeDigest !== merge.mergeDigest || !id(p.caseId) || 'tc-' + String(p.caseId) !== merge.caseAssetId ||
        p.caseVersion !== merge.caseDraft.version || p.roleId !== merge.roleId || p.targetId !== merge.targetId || p.viewportId !== merge.viewportId ||
        !Array.isArray(p.assertions) || p.assertions.length === 0 || p.assertions.length > 128)
        return fail('plan-context');
    const operations = ordered ? (version === 7 ? parseWorkorderV7 : version === 6 ? parseReviewedV6 : version === 5 ? parsePersonnelOperations : parseOrderedOperations)(p, merge.caseDraft.steps.map(s => typeof s.id === 'string' ? s.id : fail('step-id'))) : [];
    const items = new Map();
    for (const raw of p.assertions) {
        const a = obj(raw, 'id stepId kind label expected');
        if (!id(a.id) || !id(a.stepId) || ((version === 5 || version === 6 || version === 7) ? !validAssertionValue(a.kind, a.expected) : !acceptsBooleanPredicate(p.version, a.kind) || typeof a.expected !== 'boolean') || !desc(a.label, 120) || items.has(String(a.id)))
            return fail('plan-assertion');
        items.set(String(a.id), a);
    }
    const m = obj(mapping, 'version steps');
    if (m.version !== 1 || !Array.isArray(m.steps) || m.steps.length !== merge.bindings.length)
        return fail('mapping');
    const seen = new Set(), used = new Set();
    let allMapped = merge.missingStepIds.length === 0;
    const steps = m.steps.map((row) => {
        const s = obj(row, 'stepId expectationId assertions uncovered');
        const b = merge.bindings.find(x => x.stepId === s.stepId && x.expectationId === s.expectationId);
        if (!b || seen.has(b.expectationId) || !Array.isArray(s.uncovered) || s.uncovered.length > 32 || s.uncovered.some(x => !desc(x, 256)) ||
            !Array.isArray(s.assertions) || s.assertions.length > 128 || (!s.assertions.length && !s.uncovered.length))
            return fail('step');
        seen.add(b.expectationId);
        if (s.uncovered.length)
            allMapped = false;
        const group = new Set();
        const assertions = s.assertions.map((rawAssertion) => {
            const a = obj(rawAssertion, 'id kind label expected rationale'), plan = items.get(String(a.id));
            if (!plan || group.has(String(a.id)) || plan.stepId !== b.stepId || plan.kind !== a.kind || plan.label !== a.label || !sameAssertionValue(plan.expected, a.expected) || !desc(a.rationale, 512))
                return fail('assertion-mismatch');
            group.add(String(a.id));
            used.add(String(a.id));
            return { ...plan, rationale: a.rationale };
        });
        return { ...(ordered ? { planStepIndex: operations.findIndex(o => o.stepId === b.stepId), operation: operations.find(o => o.stepId === b.stepId) } : {}), stepId: b.stepId, stepAction: b.stepAction, expectationId: b.expectationId, expectationAssetDigest: b.expectationAssetDigest,
            revision: b.revision, headDigest: b.headDigest, expected: b.expected, assertions, uncovered: s.uncovered.map((x) => String(x)) };
    });
    if (used.size !== items.size)
        return fail('orphan');
    const message = { kind: 'assertion-semantics-review-v1', reviewerId, issuedAtMs, expiresAtMs, nonce, mergeDigest: merge.mergeDigest,
        packetId: merge.packetId, baseCaseDigest: merge.baseCaseDigest, caseId: merge.caseAssetId, caseVersion: merge.caseDraft.version,
        roleId: merge.roleId, targetId: merge.targetId, viewportId: merge.viewportId, planDigest: sha(planBytes), steps, missingStepIds: [...merge.missingStepIds], allMapped };
    // 按原生步骤排列，不按映射行排列；此视图只解释签署原件，不写入历史回执或冒充运行观测。
    const reviewView = ordered ? { kind: 'ordered-step-review-view', planDigest: message.planDigest,
        caseId: message.caseId, caseVersion: message.caseVersion, executionAuthorized: false,
        steps: operations.map((op, i) => {
            const rows = steps.filter(s => s.stepId === op.stepId);
            return { position: i + 1, stepId: op.stepId,
                precondition: 'from' in op ? { kind: 'visible-region', label: op.from } : op.kind === 'set-checked' ? { kind: 'checked', label: op.label, expected: op.fromChecked } : op.kind !== 'select-option' ? { kind: 'input-text', label: op.label, expected: op.fromText } : { kind: 'selected-option', label: op.label, expected: op.fromOption },
                action: 'from' in op ? { kind: op.kind, label: op.label, to: op.to } : op.kind === 'set-checked' ? { kind: op.kind, label: op.label, checked: op.checked } : op.kind !== 'select-option' ? { kind: op.kind, label: op.label, text: op.text } : { kind: op.kind, label: op.label, option: op.option },
                requirements: rows.map(row => ({ expectationId: row.expectationId, revision: row.revision, expected: row.expected,
                    assertions: row.assertions.map(a => ({ ...a })), uncovered: [...row.uncovered] })) };
        }) } : undefined;
    return { message, signingBytesBase64: Buffer.from(canonicalJson(message)).toString('base64'), ...(reviewView ? { reviewView } : {}) };
}
export function verifyAssertionSemantics(merge, planBytes, mapping, receipt, trust, now) {
    if (!isRecomputedExpectationMerge(merge) || merge.verifiedAtMs !== now || !Number.isSafeInteger(now))
        return fail('fresh-merge');
    const r = obj(receipt, 'kind reviewerId issuedAtMs expiresAtMs nonce mergeDigest packetId baseCaseDigest caseId caseVersion roleId targetId viewportId planDigest steps missingStepIds allMapped signature');
    if (typeof r.issuedAtMs !== 'number' || typeof r.expiresAtMs !== 'number' || typeof r.nonce !== 'string' || now < r.issuedAtMs || now >= r.expiresAtMs ||
        typeof r.signature !== 'string' || !/^[A-Za-z0-9_-]{86}$/.test(r.signature))
        return fail('time-signature');
    const { message } = prepareAssertionSemantics(merge, planBytes, mapping, trust.reviewerId, r.issuedAtMs, r.expiresAtMs, r.nonce);
    const { signature, ...signed } = r;
    const key = createPublicKey(trust.publicKeyPem);
    const fingerprint = sha(key.export({ format: 'der', type: 'spki' }));
    if (key.asymmetricKeyType !== 'ed25519' || merge.bindings.some(b => b.keyFingerprint === fingerprint || b.reviewerId === trust.reviewerId) ||
        canonicalJson(message) !== canonicalJson(signed) || !verify(null, Buffer.from(canonicalJson(message)), key, Buffer.from(signature, 'base64url')))
        return fail('signature');
    const result = { ...message, reviewerKeyDigest: fingerprint, semanticsDigest: sha(canonicalJson({ message, fingerprint })), verifiedAtMs: now,
        executionAuthorization: 'not-granted', evidenceAuthorization: 'not-granted', productionTrustEstablished: false, executed: 0, passed: 0 };
    produced.set(result, sha(canonicalJson(result)));
    return result;
}
