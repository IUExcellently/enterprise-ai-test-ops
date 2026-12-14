import {expect,it} from 'vitest';
import {compileEfficientWeb} from '../generation/efficient-web.js';
import {projectEfficientWebObservation as project} from './efficient-web-observation.js';
const digest='sha256:'+'a'.repeat(64);
const target={by:'label',name:'姓名'};
const check={op:'expect-value',target,expected:'示例',source:'PRD',ref:'AC1',digest};
const plan={version:1,caseId:'tc-example',steps:[{op:'fill',target,value:'示例'},check,
  {...check,op:'expect-visible',expected:true,source:'UED',digest:'sha256:'+'b'.repeat(64)}]};
const {planDigest}=compileEfficientWeb(plan);
const binding={planDigest,admissionDigest:digest,executorDigest:'sha256:'+'c'.repeat(64)};
const result={planDigest,status:'Passed',completed:3,observed:[true,true],remaining:0,modelCalls:0,
  formalReady:false,nativeRun:null,evidenceCount:0,intervention:null};
it('来源逐条核对，摘要绑定但不产生原生事实',()=>{
  const p=project(plan,result,binding);
  expect(p).toMatchObject({formalReady:false,evidenceEligible:false,counts:{passed:2},criteria:[{source:'PRD'},{source:'UED'}]});
  expect(JSON.stringify(p)).not.toContain('示例');
  for(const key of ['executorDigest','admissionDigest'])expect(project(plan,result,{...binding,[key]:'sha256:'+'f'.repeat(64)}).observationDigest).not.toBe(p.observationDigest);
});
it('区分失败阻断与中断未运行',()=>{
  const fail={...result,status:'Failed',completed:2,remaining:1,observed:[false],intervention:'review-failure'};
  expect(project(plan,fail,binding).counts).toMatchObject({failed:1,blocked:1});
  const stop={...result,status:'Unknown',completed:1,remaining:2,observed:[],intervention:'reconcile-before-retry'};
  expect(project(plan,fail,binding).reportSteps[1]?.steps[0]?.error).toBeDefined();
  expect(project(plan,stop,binding).reportStatus).toBe('interrupted');
  expect(project(plan,stop,binding).reportSteps).toHaveLength(1);
  expect(project(plan,stop,binding).counts).toMatchObject({indeterminate:1,notRun:1});
});
it('拒绝计划漂移、稀疏或伪造结果及越权字段',()=>{
  for(const patch of [{observed:Array(2)},{observed:[true,1]},{observed:[false,true]},{completed:2,remaining:1,observed:[true]},
    {modelCalls:1},{evidenceCount:1},{nativeRun:{}},{formalReady:true},{extra:true},{planDigest:digest},
    {status:'Unknown',intervention:'reconcile-before-retry'},{status:'Failed',intervention:'review-failure'}])
    expect(()=>project(plan,{...result,...patch},binding)).toThrow();
  expect(()=>project(plan,result,{...binding,planDigest:digest})).toThrow();
});
