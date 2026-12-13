import {validAssertionValue,sameAssertionValue,type PersonnelPredicate,type AssertionValue} from '../project-explorer/personnel-v5.js';
import type {ExecutionRecord,ExecutionStep,PinnedRef} from '../assets/index.js';

export type DispatchAssertionSpec=Readonly<{
  id:string;stepId:string;kind:'visible'|'required'|'enabled'|'checked'|'readonly'|PersonnelPredicate;label:string;expected:AssertionValue;
}>;
export type DispatchAssertionFact=DispatchAssertionSpec & Readonly<{
  actual:AssertionValue;passed:boolean;observedAt:string;
}>;
type ResultInput={
  runId:string;executionId:string;configuration:string;testCase:PinnedRef;
  steps:readonly {id:string;action:string}[];expected:readonly DispatchAssertionSpec[];
  actual:readonly DispatchAssertionFact[];startedAt:string;finishedAt:string;problem?:string;
};
export const reviewedDispatchActor={type:'program',id:'ai-testops'} as const;
export const reviewedDispatchEvidenceName='受信合成选择：逐断言结构化观测';

/** 不推断未采集断言，也不将缺项伪装成业务失败。可信来源及摘要由调用层核验。 */
export function projectReviewedDispatchResult(input:ResultInput):ExecutionRecord{
  const {runId,executionId,configuration,testCase,startedAt,finishedAt}=input;
  const statusError={type:'dispatch-incomplete',message:'必要断言或浏览器执行结果不完整'};
  const known=new Map(input.expected.map(a=>[a.id,a]));
  const facts=new Map<string,DispatchAssertionFact>();
  let anomaly=!!input.problem||known.size!==input.expected.length||input.expected.length===0;
  let last=-1;
  for(const entry of input.actual){
    const idx=input.expected.findIndex(a=>a.id===entry.id),match=known.get(entry.id);
    if(!match||idx<=last||facts.has(entry.id)||match.stepId!==entry.stepId||match.kind!==entry.kind||
      match.label!==entry.label||!sameAssertionValue(match.expected,entry.expected)||!validAssertionValue(entry.kind,entry.actual)||
      entry.passed!==sameAssertionValue(match.expected,entry.actual)||!Number.isFinite(Date.parse(entry.observedAt))||
      entry.observedAt<startedAt||entry.observedAt>finishedAt){
      anomaly=true;continue;
    }
    last=idx;facts.set(entry.id,entry);
  }
  const steps:ExecutionStep[]=input.steps.map(step=>{
    const group=input.expected.filter(a=>a.stepId===step.id);
    const assertions=group.flatMap(a=>{
      const fact=facts.get(a.id);if(!fact)return [];
      return [{id:a.id,description:(a.kind==='visible'?'可见：':a.kind==='enabled'?'可用：':a.kind==='input-text'?'输入文本：':a.kind==='item-count'?'条目数：':a.kind==='ordered-items'?'有序列表：':'必填：')+a.label,expected:JSON.stringify(a.expected),
        actual:JSON.stringify(fact.actual),passed:fact.passed}];
    });
    const missing=assertions.length!==group.length||!group.length;
    if(missing)anomaly=true;
    return {id:step.id,caseStep:step.id,title:step.action,
      status:assertions.some(a=>!a.passed)?'Failed':missing?assertions.length?'Error':'Not Run':'Passed',...(assertions.length?{assertions}:{})};
  });
  if(facts.size!==known.size||steps.flatMap(s=>s.assertions??[]).length!==facts.size)anomaly=true;
  const status=anomaly?'Error':steps.some(s=>s.status==='Failed')?'Failed':'Passed';
  return {schemaVersion:1,kind:'ExecutionRecord',id:executionId,run:{id:runId},testCase,configuration,
    executedBy:reviewedDispatchActor,recordedAt:finishedAt,startedAt,finishedAt,status,
    ...(anomaly?{reason:{category:statusError.type,message:statusError.message}}:{}),
    attempts:[{number:1,status,startedAt,finishedAt,steps,...(anomaly?{error:statusError}:{})}]};
}
