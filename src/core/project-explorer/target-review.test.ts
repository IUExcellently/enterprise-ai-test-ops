import { describe, expect, it } from 'vitest';
import { prepareTargetReview } from './target-review.js';
import { prepareTargetPreview } from './target-preview.js';

const target = {version:1,entry:'http://localhost:8080/start',assetOrigins:[],apiOrigins:[],maxRequests:4,maxResponseBytes:1024};
const input = {version:1,projectId:'p1',sessionId:'s1',roleId:'r1',target,validFrom:'2026-01-01T12:00:00.000Z',validUntil:'2026-01-01T12:01:00.000Z',maxTotalBytes:2048,maxDurationMs:30000};

describe('目标观察的独立离线审核材料', () => {
  it('已过拟议窗口仍只生成同一份无权限材料，真实目标和回环均不授予传输', () => {
    const review = prepareTargetReview(input);
    expect(review).toMatchObject({purpose:'target-observation-review',proposedAction:'observe-only',targetScopeDigest:prepareTargetPreview(target).scopeDigest,
      status:'blocked-no-transport',reviewStatus:'unsigned-proposal',networkRequests:0,executionAuthorized:false});
    expect(review.reviewDigest).not.toBe(review.targetScopeDigest);
    expect(prepareTargetReview({...input,target:{...target,entry:'https://app.invalid/'}})).toMatchObject({networkRequests:0,executionAuthorized:false});
    expect(prepareTargetReview({...input,target:{...target,entry:'http://LOCALHOST:8080/start'}}).reviewDigest).toBe(review.reviewDigest);
  });
  it.each([{projectId:'p2'},{sessionId:'s2'},{roleId:'r2'},{validUntil:'2026-01-01T12:02:00.000Z'},{validFrom:'2026-01-01T11:59:00.000Z'},
    {maxTotalBytes:1024},{maxDurationMs:20000},{target:{...target,maxRequests:3}},{target:{...target,apiOrigins:['https://api.invalid']}}])('范围及预算均绑定独立摘要', delta => {
    expect(prepareTargetReview({...input,...delta}).reviewDigest).not.toBe(prepareTargetReview(input).reviewDigest);
  });
  it.each([{purpose:'run'},{proposedAction:'navigate'},{executionAuthorized:true},{grants:[]},{target:prepareTargetPreview(target)},
    {validUntil:input.validFrom},{validFrom:'2026-01-01'},{validUntil:'2026-02-31T12:00:00.000Z'},{validUntil:'2026-01-03T12:00:00.000Z'},
    {maxDurationMs:60001},{maxTotalBytes:0},{maxTotalBytes:67108865},{maxDurationMs:0.1},{projectId:'p1\n'},{sessionId:''},{roleId:'a/b'}])('拒绝额外权限或无效窗口和预算', delta => {
    expect(() => prepareTargetReview({...input,...delta})).toThrow();
  });
});
