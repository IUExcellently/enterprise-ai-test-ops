import {expect,it} from 'vitest';
import {buildBlackboxGraph} from '../../core/project-blackbox-graph/index.js';
import {digestTableBytes} from '../../core/table-intake/review.js';
import {inspectDeclarativePreflight} from '../../core/project-scope-review/declarative-preflight.js';
import {buildReviewedDispatch} from './__fixtures__/reviewed-dispatch-approvals.js';

it('工程替身：同一合成资产复核 D/B/E，动作有序，结构化证据是显式白名单而非默认项',()=>{
  const common={routeId:'dispatch',roleId:'synthetic-guest',viewportId:'desktop-1280x720',regions:['form']};
  const g=buildBlackboxGraph({version:1,targetId:'synthetic-loopback-dispatch',maxStates:2,maxSteps:1,observations:[
    {...common,controls:['dispatch-method'],facets:['field-hidden','field-optional']},
    {...common,controls:['dispatch-method','delivery-place'],facets:['field-visible','field-required']}
  ],actions:['choose-option-dispatch-method']});
  const w=buildReviewedDispatch(g.checkpoint,g.digest,digestTableBytes(Buffer.from('测试执行器')),1700000000000);
  expect(w.preflight).toMatchObject({planVersion:3,evidence:['structured-observation'],assertionCount:4,executionAuthorized:false});
  expect(w.approval).toMatchObject({planDigest:digestTableBytes(w.planBytes),executionAuthorized:false});
  expect(w.merge.caseDraft.steps.map(x=>x.id)).toEqual(['pickup','delivery']);
  expect((w.merge.caseDraft as Record<string,unknown>).covers).toHaveLength(2);
  for(const drift of [{evidence:[]},{evidence:['failure-screenshot']},{operations:[...w.plan.operations].reverse()},{maxOperations:5}]){
    const bytes=Buffer.from(JSON.stringify({...w.plan,...drift}));
    expect(()=>inspectDeclarativePreflight(w.scope,w.receipt,w.scopeTrust,bytes,digestTableBytes(bytes),w.merge,w.now)).toThrow();
  }
});
