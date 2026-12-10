import { expect,it } from 'vitest';
import { makeWebScenarioReview } from '../generation/web-scenario-review.js';
import { projectWebScenarioObservation } from './web-scenario-observation.js';
import { convertRun } from './convert.js';

const encode=(v:unknown)=>Buffer.from(JSON.stringify(v));
const viewport={width:375,height:900};
const review=makeWebScenarioReview(encode({scenarioVersion:1,steps:[
  {op:'navigate',path:'/form'},{op:'expect-no-horizontal-overflow',toleranceCssPx:0}]}),
encode({scopeVersion:1,routes:[{method:'GET',path:'/form',redirect:null}]}),'http://127.0.0.1:43980/form',['375x900'],'summary');
const stamp='2026-12-10T00:00:00.000Z';
const receipt={version:1,planDigest:review.planDigest,reviewDigest:review.reviewDigest,viewport,outcome:'failed',
  steps:[{step:1,op:'navigate',status:'passed'},{step:2,op:'expect-no-horizontal-overflow',status:'failed',
    layout:{kind:'page-horizontal-overflow',status:'failed',maxOverflowPx:0,viewportWidth:375,scrollWidth:500,overflowPx:125}}]};
const normalize=(r:unknown)=>projectWebScenarioObservation(encode(r),review,viewport,{startTime:stamp,duration:50});
const execute=(r:unknown)=>{
  const normalized=normalize(r);
  return convertRun({runId:'run-synthetic',items:[{testCase:{id:'tc-synthetic',version:1,digest:'sha256:'+'a'.repeat(64)},
    tests:new Map([['web-375x900','layout']])}],results:new Map([['layout',[normalized.report]]]),completed:true,
    executedBy:{type:'program',id:'fixture'},secrets:[],newId:()=> 'exe-synthetic',now:()=>stamp}).executions[0];
};
it('数值可复核的双态结果复用既有记录；不可判定不能冒充失败缺陷或通过',()=>{
  expect(execute(receipt)).toMatchObject({configuration:'web-375x900',status:'Failed',attempts:[{status:'Failed',
    steps:[{status:'Passed'},{status:'Failed',assertions:[{passed:false,actual:'整页实际横向溢出 125 CSS 像素，批准容差 0'}]}]}]});
  expect(execute({...receipt,outcome:'indeterminate',steps:[receipt.steps[0],
    {step:2,op:'expect-no-horizontal-overflow',status:'indeterminate',layout:{kind:'page-horizontal-overflow',status:'indeterminate',reason:'binding-mismatch'}}]})).toMatchObject({status:'Error'});
});
it('拒绝不一致的结果、外带页面内容、伪造视口以及不完整或重排步骤',()=>{
  for(const r of [{...receipt,outcome:'passed'},{...receipt,dom:'页面不在白名单'},
    {...receipt,viewport:{width:1280,height:900}},{...receipt,steps:[...receipt.steps].reverse()},
    {...receipt,steps:receipt.steps.slice(0,1)},
    {...receipt,steps:[receipt.steps[0],{...receipt.steps[1],layout:{...receipt.steps[1]!.layout,overflowPx:15}}]}])
    expect(()=>normalize(r)).toThrow('invalid-web-scenario-observation');
});
