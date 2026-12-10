import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { PLAN_MAX_BYTES, reviewPlan } from './plan.js';
import { makeWebPlanReview } from './web-plan-review.js';

const steps = [
  {op:'fill',role:'textbox',length:4},{op:'click',role:'button'},
  {op:'expect-value',role:'textbox',length:4},{op:'expect-text',role:'status',text:'Saved'},
];
const data = Buffer.from(JSON.stringify({planVersion:1,fixture:'profile-v1',steps}));
const target = 'http://127.0.0.1:4545/form';
const views = ['240x240','1920x1440'];
describe('离线 Web 计划审核', () => {
  it('如实列出操作而不授予权限', () => {
    const r = makeWebPlanReview(data,target,views,'summary');
    expect(r).toMatchObject({outcome:'review-only',executed:false,browserStarted:false,authorization:'not-granted',evidenceAuthorization:'not-granted',evidenceCollected:false,navigationSideEffects:'unknown',viewports:[{width:240,height:240},{width:1920,height:1440}]});
    expect(r.operations).toEqual(steps.map((s,i)=>({...s,step:i+1,disposition:i < 2 ? 'potential-state-change' : 'assertion'})));
    expect(r.planDigest).toBe(createHash('sha256').update(data).digest('hex'));
    expect(r.reviewDigest).toMatch(/^[a-f0-9]{64}$/);
    expect(JSON.stringify(r)).not.toContain(reviewPlan(data,target).sha256);
    expect(makeWebPlanReview(data,target,views,'summary')).toEqual(r);
    for (const other of [
      makeWebPlanReview(Buffer.concat([data,Buffer.from(' ')]),target,views,'summary'),
      makeWebPlanReview(data,target+'2',views,'summary'),
      makeWebPlanReview(data,target,[...views].reverse(),'summary'),
      makeWebPlanReview(data,target,views,'failure-screenshot'),
    ]) expect(other.reviewDigest).not.toBe(r.reviewDigest);
  });
  it('拒绝无效视口、不受支持的证据、目标或计划', () => {
    for(const v of [[],['240x240','240x240'],['239x300'],['1921x300'],['300x239'],['300x1441'],['0240x900'],['240x900\n'],['240x240','241x241','242x242','243x243','244x244'],Array<string>(1)]) {
      expect(()=>makeWebPlanReview(data,target,v,'summary')).toThrow();
    }
    expect(()=>makeWebPlanReview(data,target,views,'trace' as never)).toThrow();
    expect(()=>makeWebPlanReview(data,'https://example.invalid/',views,'summary')).toThrow();
    expect(()=>makeWebPlanReview(data,undefined as never,views,'summary')).toThrow();
    expect(()=>makeWebPlanReview(new Uint8Array(PLAN_MAX_BYTES+1),target,views,'summary')).toThrow();
    expect(()=>makeWebPlanReview(Buffer.from('{}'),target,views,'summary')).toThrow();
  });
});
