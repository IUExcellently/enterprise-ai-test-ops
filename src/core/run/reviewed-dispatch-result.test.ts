import {expect,it} from 'vitest';
import {projectReviewedDispatchResult,type DispatchAssertionFact} from './reviewed-dispatch-result.js';

const startedAt='2026-12-01T00:00:00.000Z',finishedAt='2026-12-01T00:00:02.000Z';
const fact={id:'visible',stepId:'delivery',kind:'visible',label:'地点',expected:true,actual:true,passed:true,observedAt:startedAt} as const satisfies DispatchAssertionFact;
const failed={...fact,id:'required',kind:'required',actual:false,passed:false} as const satisfies DispatchAssertionFact;
const input={runId:'run-example',executionId:'exe-example',configuration:'chrome',testCase:{id:'tc-case',version:2,digest:'sha256:'+'a'.repeat(64)},
  startedAt,finishedAt,steps:[{id:'delivery',action:'选择配送'}],expected:[fact,failed]};
it('逐条记录显示通过与必填失败，不将步骤判为通过',()=>{
  expect(projectReviewedDispatchResult({...input,actual:[fact,failed]})).toMatchObject({status:'Failed',attempts:[{steps:[{caseStep:'delivery',assertions:[
    {id:'visible',actual:'true',passed:true},{id:'required',actual:'false',passed:false},
  ]}]}]});
});
it('遗漏、乱序或不一致的观察不能产生通过记录',()=>{
  for(const actual of [[fact],[failed,fact],[fact,{...failed,passed:true}],[fact,{...failed,observedAt:'2026-12-02'}]]){
    expect(projectReviewedDispatchResult({...input,actual})).toMatchObject({status:'Error'});
  }
});
