import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { compileEfficientWeb } from './efficient-web.js';
import { syntheticTarget } from './target.js';
import { makeWebScenarioReview } from './web-scenario-review.js';
/** 只读转换：标签与原生文本框的对应关系仍需审核，任何不支持步骤均阻断整份交接。 */
export function prepareEfficientWebHandoff(input, scopeBytes, target, viewports) {
    const { plan, planDigest, assertions } = compileEfficientWeb(input);
    const origin = syntheticTarget(target);
    const blockers = [];
    const base = { planDigest, caseId: plan.caseId, assertions, blockers, executionAuthorized: false,
        evidenceAuthorized: false, formalReady: false, apiAuthorized: false,
        uiAuthorized: false, securityAuthorized: false };
    const blocked = () => ({ ...base, outcome: 'blocked', review: null, handoffDigest: null });
    const allowed = (s, max) => s.length <= max && s === s.trim() && /^[\p{L}\p{N}\p{M} _.,，。！？：:()（）+-]+$/u.test(s);
    const steps = plan.steps.map((op, index) => {
        const step = index + 1;
        if (step > 24)
            blockers.push({ step, reason: 'scenario-step-limit' });
        if (step === 1 && op.op !== 'navigate')
            blockers.push({ step, reason: 'initial-navigation-required' });
        if (op.op === 'navigate') {
            if (op.path.length > 100 || !/^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+){0,5}$/u.test(op.path))
                blockers.push({ step, reason: 'unsupported-route' });
            return op;
        }
        if ((op.op === 'fill' || op.op === 'expect-value') && op.target.by === 'label') {
            const value = 'expected' in op ? op.expected : op.value;
            if (!allowed(op.target.name, 64) || !allowed(value, 96))
                blockers.push({ step, reason: 'unsupported-textbox-material' });
            return { op: op.op, role: 'textbox', name: op.target.name, value };
        }
        blockers.push({ step, reason: 'unsupported-operation-or-locator' });
        return null;
    });
    if (blockers.length)
        return blocked();
    const review = makeWebScenarioReview(Buffer.from(canonicalJson({ scenarioVersion: 1, steps })), scopeBytes, origin, viewports, 'summary');
    for (const op of review.operations) {
        if (op.op === 'navigate' && op.request.redirect !== null)
            blockers.push({ step: op.step, reason: 'redirect-not-supported' });
    }
    if (blockers.length)
        return blocked();
    const handoffDigest = 'sha256:' + createHash('sha256').update('efficient-web-handoff:v1\0').update(canonicalJson({
        planDigest, assertions, reviewDigest: review.reviewDigest,
    })).digest('hex');
    return { ...base, outcome: 'review-only', review, handoffDigest };
}
