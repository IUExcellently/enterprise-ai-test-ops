import { createHash } from 'node:crypto';
import { PLAN_MAX_BYTES, reviewPlan } from './plan.js';

type Evidence = 'summary' | 'failure-screenshot';

/** 只审核受限合成计划；既不访问目标，也不授予执行或证据采集权限。 */
export function makeWebPlanReview(bytes: Uint8Array, target: string, viewports: readonly string[], evidence: Evidence) {
  if (!(bytes instanceof Uint8Array) || bytes.length > PLAN_MAX_BYTES || typeof target !== 'string') throw new Error('invalid-plan');
  if (evidence !== 'summary' && evidence !== 'failure-screenshot') throw new Error('invalid-evidence');
  if (!Array.isArray(viewports) || viewports.length < 1 || viewports.length > 4 || new Set(viewports).size !== viewports.length) throw new Error('invalid-viewports');
  const sizes = Array.from(viewports, (value: unknown) => {
    if (typeof value !== 'string' || !/^[1-9][0-9]{2,3}x[1-9][0-9]{2,3}$/u.test(value)) throw new Error('invalid-viewports');
    const [width, height] = value.split('x').map(Number) as [number, number];
    if (width < 240 || width > 1920 || height < 240 || height > 1440 || value !== width + 'x' + height) throw new Error('invalid-viewports');
    return {width, height};
  });
  const snapshot = Uint8Array.from(bytes);
  const {plan, target: normalized} = reviewPlan(snapshot, target);
  if (!normalized) throw new Error('invalid-target');
  const planDigest = createHash('sha256').update(snapshot).digest('hex');
  const reviewDigest = createHash('sha256').update('ai-testops:web-plan-review\0').update(JSON.stringify([1, normalized, planDigest, sizes, evidence])).digest('hex');
  return {
    outcome:'review-only', executed:false, browserStarted:false, authorization:'not-granted',
    navigationSideEffects:'unknown', evidenceAuthorization:'not-granted', evidenceCollected:false,
    reviewVersion:1, target:normalized, planDigest, reviewDigest, viewports:sizes, evidence,
    declaredNames:plan.names ?? null,
    operations:plan.steps.map((s,i) => ({step:i+1, ...s, disposition:s.op === 'click' || s.op === 'fill' ? 'potential-state-change' as const : 'assertion' as const})),
  } as const;
}
