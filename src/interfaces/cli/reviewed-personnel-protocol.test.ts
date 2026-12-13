import {describe,it,expect} from 'vitest';
import {buildBlackboxGraph} from '../../core/project-blackbox-graph/index.js';
import {buildReviewedPersonnel} from './__fixtures__/reviewed-personnel-approvals.js';
import {parsePersonnelOperations} from '../../core/project-explorer/personnel-v5.js';

const common={routeId:'personnel-directory',roleId:'synthetic-guest',viewportId:'desktop-1280x720',regions:['directory'],controls:['personnel-query','personnel-results']};
// 此图是协议工程替身；真正的浏览器来源见消费者独立验收。
const graph=buildBlackboxGraph({version:1,targetId:'synthetic-personnel-search',maxStates:3,maxSteps:3,
  observations:['empty','match','none','empty'].map(f=>({...common,facets:['query-'+f]})),
  actions:['fill-approved-personnel-query','fill-approved-personnel-query','clear-personnel-query']});
const identity='sha256:'+'3'.repeat(64);
describe('V5 合成人员搜索正式协议',()=>{
  it('逐步绑定不同的来源边，审核九项有类型的断言，即使空列表或空字符串也保留',()=>{
    const b=buildReviewedPersonnel(graph.checkpoint,graph.digest,identity);
    expect(b.approval.planDigest).toBe(b.preflight.planDigest);
    expect(b.plan.assertions.map(a=>a.expected)).toEqual(['合成甲',1,['合成甲'],'无匹配',0,[],'',3,['合成甲','合成乙','合成丙']]);
    expect(b.preflight).toMatchObject({planVersion:5,assertionCount:9,executionAuthorized:false});
    expect(b.proofs.map(p=>p.asset.originalObservation.edgeIndex)).toEqual([0,1,2]);
  });
  it('拒绝任意输入、伪造类型、遗漏断言、错误初始输入、额外字段和替换目标',()=>{
    const {plan}=buildReviewedPersonnel(graph.checkpoint,graph.digest,identity);
    const ids=plan.operations.map(o=>o.stepId);
    const reject=(alter:(p:Record<string,unknown>)=>void)=>{const p=structuredClone(plan) as unknown as Record<string,unknown>;alter(p);expect(()=>parsePersonnelOperations(p,ids)).toThrow();};
    reject(p=>{(p.operations as Record<string,unknown>[])[0]!.text='任意文本';});
    reject(p=>{(p.assertions as Record<string,unknown>[])[0]!.expected=false;});
    reject(p=>{(p.assertions as unknown[]).pop();});
    reject(p=>{(p.operations as Record<string,unknown>[])[1]!.fromText='';});
    reject(p=>{(p.operations as Record<string,unknown>[])[1]!.url='unapproved';});
    reject(p=>{p.targetId='external';});
  });
});

