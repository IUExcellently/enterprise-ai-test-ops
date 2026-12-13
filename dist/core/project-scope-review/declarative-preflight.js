import { parseWorkorderV7 } from '../project-explorer/workorder-v7.js';
import { parseReviewedV6 } from '../project-explorer/bounded-v6.js';
import { parsePersonnelOperations, validAssertionValue } from '../project-explorer/personnel-v5.js';
import { acceptsBooleanPredicate, parseOrderedOperations } from '../project-explorer/declarative-operations.js';
import { isRecomputedExpectationMerge } from '../project-explorer/expectation-merge.js';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
import { digestTableBytes } from '../table-intake/review.js';
import { prepareProjectScope, verifyProjectScopeReview } from './index.js';
function fail(reason) { throw Error('declarative-preflight-' + reason); }
function object(v, keys) {
    if (!v || typeof v !== 'object' || Array.isArray(v))
        return fail('shape');
    if (keys && Object.keys(v).sort().join(' ') !== keys.split(' ').sort().join(' '))
        return fail('shape');
    // 比较键数与逐键存在性；键名中的空格不能冒充两个合法键。
    if (keys && !keys.split(' ').every(k => Object.hasOwn(v, k)))
        return fail('shape');
    return v;
}
function list(v) { return Array.isArray(v) && v.length <= 64 ? v : fail('list'); }
function identifier(v) { return typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u.test(v) ? v : fail('identifier'); }
function within(v, max) { return typeof v === 'number' && Number.isSafeInteger(v) && v > 0 && v <= max ? v : fail('budget'); }
function hash(v) { return digestTableBytes(Buffer.from(canonicalJson(v))); }
// 只表示本进程重算过，签署与一次性运行许可仍各自独立。
const livePreflights = new WeakMap();
export function isLiveDeclarativePreflight(value) {
    if (!value || typeof value !== 'object' || !livePreflights.has(value))
        return false;
    try {
        return livePreflights.get(value) === hash(value);
    }
    catch {
        return false;
    }
}
/** merge 仅允许调用方在同一进程通过原始资产、回执和独立链头重建；自报摘要不构成来源认证。 */
export function inspectDeclarativePreflight(prepared, scopeReceipt, trust, actualPlan, expectedPlanDigest, merge, now) {
    const review = verifyProjectScopeReview(prepared, scopeReceipt, trust, now);
    const scope = prepareProjectScope(prepared.packetDigest, prepared.knownCaseIds, prepared.scope).scope;
    if (!(actualPlan instanceof Uint8Array) || !actualPlan.byteLength || actualPlan.byteLength > 65536)
        return fail('plan-bytes');
    const bytes = Buffer.from(actualPlan);
    if (digestTableBytes(bytes) !== expectedPlanDigest)
        return fail('plan-bytes');
    const parsed = parseAssetBytes(bytes, 'declarative-plan.json', 'json');
    if (!parsed.ok)
        return fail('plan-json');
    const version = parsed.value?.version;
    const ordered = version === 3 || version === 4 || version === 5 || version === 6 || version === 7;
    const p = object(parsed.value, (ordered ? 'operations ' : '') + 'version packetId mergeDigest caseId caseVersion roleId targetId viewportId maxDurationMs maxOperations evidence stopConditions assertions');
    if (!isRecomputedExpectationMerge(merge))
        return fail('merge-provenance');
    const { verifiedAtMs, mergeDigest, ...body } = object(merge);
    if (verifiedAtMs !== now || mergeDigest !== hash(body) || p.mergeDigest !== mergeDigest || body.kind !== 'merged-assertion-draft' ||
        body.reviewStatus !== 'draft-only' || list(body.missingStepIds).length)
        return fail('merge');
    const caseId = identifier(p.caseId), roleId = identifier(p.roleId), targetId = identifier(p.targetId), viewportId = identifier(p.viewportId);
    const draft = object(body.caseDraft);
    if ((p.version !== 1 && p.version !== 2 && !ordered) || p.packetId !== prepared.packetDigest || p.packetId !== body.packetId || body.caseAssetId !== 'tc-' + caseId ||
        draft.id !== body.caseAssetId || typeof body.baseVersion !== 'number' || !Number.isSafeInteger(body.baseVersion) || body.baseVersion < 1 ||
        draft.version !== body.baseVersion + 1 || p.caseVersion !== draft.version)
        return fail('case');
    if (!scope.includedCases.includes(caseId) || !scope.roles.includes(roleId) || !scope.targets.includes(targetId) ||
        !scope.operations.includes('assert') || scope.forbiddenOperations.includes('assert') ||
        [scope.moduleIds, scope.pageIds, scope.priorities, scope.testTypes, scope.accountRefs, scope.apiRefs].some(f => f.length) ||
        (scope.devices.length && !scope.devices.includes(viewportId)))
        return fail('scope');
    const evidence = list(p.evidence).map(identifier);
    if (ordered && ((version !== 7 && version !== 6 && (!scope.operations.includes(version === 5 ? 'search' : 'select') || scope.forbiddenOperations.includes(version === 5 ? 'search' : 'select'))) ||
        !scope.evidence.includes('structured-observation')))
        return fail('scope-operation-evidence');
    if ((ordered ? canonicalJson(evidence) !== canonicalJson(['structured-observation']) : evidence.length > 0) || canonicalJson(list(p.stopConditions).map(identifier).sort()) !== canonicalJson(scope.stopConditions))
        return fail('boundaries');
    const budget = within(p.maxOperations, scope.maxOperations);
    within(p.maxDurationMs, scope.maxDurationMs);
    if (version === 7 && ['navigate', 'select', 'open-detail'].some(k => !scope.operations.includes(k) || scope.forbiddenOperations.includes(k)))
        return fail('scope-operation-evidence');
    if (version === 6) {
        const required = parseReviewedV6(p, list(draft.steps).map(s => identifier(object(s).id))).map(op => op.kind === 'fill-approved' || op.kind === 'clear' ? 'search' : 'select');
        if (required.some(operation => !scope.operations.includes(operation) || scope.forbiddenOperations.includes(operation)))
            return fail('scope-operation-evidence');
    }
    const assertions = list(p.assertions), steps = list(draft.steps), bindings = list(body.bindings).map(b => object(b));
    if (ordered)
        (version === 7 ? parseWorkorderV7 : version === 6 ? parseReviewedV6 : version === 5 ? parsePersonnelOperations : parseOrderedOperations)(p, steps.map(s => identifier(object(s).id)));
    if (!steps.length || !assertions.length || assertions.length > budget ||
        new Set(bindings.map(b => b.stepId)).size !== steps.length)
        return fail('coverage');
    const visited = new Set(), assertionIds = new Set();
    let previousIndex = -1;
    for (const raw of assertions) {
        const a = object(raw, p.version === 1 ? 'stepId kind locator expected' : 'id stepId kind label expected'), id = identifier(a.stepId);
        const i = steps.findIndex(s => object(s).id === id);
        if (i < 0 || i < previousIndex || (p.version === 1 && visited.has(id)))
            return fail('coverage');
        previousIndex = i;
        const step = object(steps[i]), bound = bindings.filter(b => b.stepId === id);
        if (!bound.length)
            return fail('coverage');
        visited.add(id);
        for (const b of bound) {
            const o = object(b.originalObservation);
            if (b.stepAction !== step.action || b.expected !== step.expected || typeof step.expected !== 'string' || !step.expected.trim() ||
                o.roleId !== roleId || o.targetId !== targetId || o.viewportId !== viewportId)
                return fail('binding');
        }
        if (p.version === 1) {
            const l = object(a.locator, 'by value');
            if (a.kind !== 'visible' || a.expected !== true || l.by !== 'test-id' || typeof l.value !== 'string' || !(/^[a-z][a-z0-9-]{0,63}$/u.test(l.value)))
                return fail('assertion');
        }
        else {
            const aid = identifier(a.id);
            if (assertionIds.has(aid) || ((version === 5 || version === 6 || version === 7) ? !validAssertionValue(a.kind, a.expected) : !acceptsBooleanPredicate(p.version, a.kind) || typeof a.expected !== 'boolean') ||
                typeof a.label !== 'string' || a.label.length < 1 || a.label.length > 80 || a.label !== a.label.trim() ||
                !/^[\p{L}\p{N} ()_-]+$/u.test(a.label))
                return fail('assertion');
            assertionIds.add(aid);
        }
    }
    if (visited.size !== steps.length)
        return fail('coverage');
    const binding = { scopeDigest: review.scopeDigest, scopeReceiptDigest: review.receiptDigest, packetId: prepared.packetDigest, mergeDigest, planDigest: expectedPlanDigest };
    const intent = p.version === 2 || ordered ? { planVersion: ordered ? version : 2, targetId, roleId, viewportId, maxOperations: p.maxOperations,
        maxDurationMs: p.maxDurationMs, stopConditions: scope.stopConditions, evidence,
        scopeReviewerId: review.reviewerId, scopeReviewerKeyDigest: digestTableBytes(trust.key.export({ format: 'der', type: 'spki' })),
        scopeExpiresAtMs: review.expiresAtMs } : {};
    const result = { ...binding, ...intent, ...(p.version === 2 || ordered ? { verifiedAtMs: now } : {}), preflightDigest: hash({ ...binding, ...intent }), caseId,
        caseVersion: p.caseVersion, assertionCount: assertions.length, stage: 'E-preflight-only',
        admission: 'review-required', businessAssertionEquivalence: 'requires-independent-review', locatorVerification: 'not-observed',
        independentStageEApproval: 'not-granted', executionAuthorization: 'not-granted', executionAuthorized: false, evidenceAuthorization: 'not-granted', networkRequests: 0, executed: false };
    livePreflights.set(result, hash(result));
    return result;
}
