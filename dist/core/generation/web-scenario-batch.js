import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { makeWebScenarioReview } from './web-scenario-review.js';
const deny = () => { throw Error('invalid-web-scenario-batch'); };
const hash = (tag, value) => 'sha256:' + createHash('sha256').update(tag + '\0' + canonicalJson(value)).digest('hex');
function pin(ref, prefix) {
    const { id, version, digest } = ref;
    if (typeof id !== 'string' || id.length > 64 || !id.startsWith(prefix + '-') || !/^(ac|tc)-[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(id) ||
        !Number.isSafeInteger(version) || version < 1 || version > 1000000 || typeof digest !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(digest))
        return deny();
    return { id, version, digest };
}
/** 只计算离线的顺序执行建议；不访问目标，不签发审批，也不意味着每个用例均有可运行断言。 */
export function prepareScenarioBatch(cases, limit) {
    if (cases.length < 1 || cases.length > 128 || ![limit.get, limit.post, limit.timeMs].every(n => Number.isSafeInteger(n) && n >= 0))
        return deny();
    const seen = new Set(), criteriaPins = new Map();
    const total = { get: 0, post: 0, timeMs: 0 };
    const slots = cases.flatMap(input => {
        const caseRef = pin(input.caseRef, 'tc');
        if (seen.has(caseRef.id) || input.criteria.length > 128 || !Number.isSafeInteger(input.timeoutMs) || input.timeoutMs < 1 || input.timeoutMs > 90000)
            return deny();
        seen.add(caseRef.id);
        const r = makeWebScenarioReview(input.planBytes, input.scopeBytes, input.target, input.viewports, input.evidence);
        const assertions = r.operations.filter(o => ['expect-text', 'expect-value', 'expect-no-horizontal-overflow'].includes(o.op)).map(o => o.step);
        const used = new Set();
        const mapping = input.criteria.map(m => {
            const criterionRef = pin(m.criterionRef, 'ac'), id = criterionRef.id, bound = canonicalJson(criterionRef);
            if (used.has(id) || (criteriaPins.has(id) && criteriaPins.get(id) !== bound) ||
                m.assertionSteps.length > assertions.length || new Set(m.assertionSteps).size !== m.assertionSteps.length || !m.assertionSteps.every(i => assertions.includes(i)))
                return deny();
            used.add(id);
            criteriaPins.set(id, bound);
            return { criterionRef, assertionSteps: [...m.assertionSteps].sort((a, b) => a - b) };
        });
        const budget = { get: 0, post: 0, timeMs: input.timeoutMs };
        for (const op of r.operations)
            if (op.op === 'submit' || op.op === 'navigate') {
                if (op.request.method === 'GET')
                    budget.get++;
                else
                    budget.post++;
                if (op.request.redirect !== null)
                    budget.get++;
            }
        return r.viewports.map(viewport => {
            total.get += budget.get;
            total.post += budget.post;
            total.timeMs += budget.timeMs;
            const material = { caseRef, mapping, assertions, planDigest: r.planDigest, scopeDigest: r.scopeDigest, reviewDigest: r.reviewDigest, viewport, budget };
            return { ...material, slotKey: hash('web-scenario-slot:v1', material) };
        });
    });
    if (total.get > limit.get || total.post > limit.post || total.timeMs > limit.timeMs)
        return deny();
    const material = { version: 1, mode: 'sequential-review-only', slots, total, limit: { ...limit } };
    return { ...material, executionAuthorized: false, batchDigest: hash('web-scenario-batch:v1', material) };
}
/** 汇总上游已核验的观测投影，不作为证据认证、正式覆盖证明或质量门禁。 */
export function summarizeScenarioBatch(batch, results) {
    const { batchDigest, executionAuthorized, ...material } = batch;
    if (executionAuthorized !== false || hash('web-scenario-batch:v1', material) !== batchDigest || results.length > batch.slots.length)
        return deny();
    const keys = new Set(batch.slots.map(s => s.slotKey)), byKey = new Map();
    const valid = (s) => ['passed', 'failed', 'indeterminate', 'not-run'].includes(s);
    for (const r of results) {
        if (r.batchDigest !== batchDigest || !keys.has(r.slotKey) || byKey.has(r.slotKey) || !valid(r.outcome))
            return deny();
        byKey.set(r.slotKey, r);
    }
    return batch.slots.map(slot => {
        const result = byKey.get(slot.slotKey);
        const asserted = new Map();
        for (const a of result?.assertions ?? []) {
            if (!slot.assertions.includes(a.step) || asserted.has(a.step) || !valid(a.status))
                return deny();
            asserted.set(a.step, a.status);
        }
        const outcome = result?.outcome ?? 'not-run';
        if (outcome === 'passed' && !slot.assertions.every(i => asserted.get(i) === 'passed') ||
            outcome === 'failed' && ![...asserted.values()].includes('failed') ||
            outcome === 'not-run' && [...asserted.values()].some(s => s !== 'not-run'))
            return deny();
        return { slotKey: slot.slotKey, outcome, criteria: slot.mapping.map(m => {
                const states = m.assertionSteps.map(i => asserted.get(i) ?? 'not-run');
                return { criterionRef: m.criterionRef, linked: true, mapped: states.length > 0,
                    observed: states.some(s => s === 'passed' || s === 'failed'),
                    passed: outcome === 'passed' && states.length > 0 && states.every(s => s === 'passed') };
            }) };
    });
}
