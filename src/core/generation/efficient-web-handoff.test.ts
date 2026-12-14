import {expect,it} from 'vitest';
import {compileEfficientWeb} from './efficient-web.js';
import {prepareEfficientWebHandoff} from './efficient-web-handoff.js';
const target={by:'label',name:'姓名'};
const route={op:'navigate',path:'/register'};
const fill={op:'fill',target,value:'张三'};
const check={op:'expect-value',target,expected:'张三',ref:'AC1',digest:'sha256:'+'a'.repeat(64),source:'PRD'};
const url='http://127.0.0.1:12345/list';
const scope=(redirect:string|null)=>Buffer.from(JSON.stringify({scopeVersion:1,routes:[
  {method:'GET',path:'/list',redirect:null},{method:'GET',path:'/register',redirect}]}));
const plan={version:1,caseId:'probe',steps:[route,fill,check]};
it('受限预审保存原始引用与双摘要，不执行或转授权',()=>{
  const review=prepareEfficientWebHandoff(plan,scope(null),url,['1280x900']);
  expect(review).toMatchObject({outcome:'review-only',planDigest:compileEfficientWeb(plan).planDigest,
    assertions:[{step:3,ref:'AC1'}],executionAuthorized:false,uiAuthorized:false,securityAuthorized:false,apiAuthorized:false,
    review:{outcome:'review-only',browserStarted:false,executed:false,authorization:'not-granted'}});
  expect(prepareEfficientWebHandoff({...plan,steps:[route,fill,{...check,ref:'AC2'}]},scope(null),url,['1280x900']).handoffDigest)
    .not.toBe(review.handoffDigest);
});
it('不静默跳过无法映射的动作，不映射重定向，不放行外部环境',()=>{
  expect(prepareEfficientWebHandoff({...plan,steps:[route,{op:'hover',target},check]},scope(null),url,['1280x900']))
    .toMatchObject({outcome:'blocked',blockers:[{step:2}],review:null});
  expect(prepareEfficientWebHandoff(plan,scope('/list'),url,['1280x900']))
    .toMatchObject({outcome:'blocked',blockers:[{step:1,reason:'redirect-not-supported'}],review:null});
  expect(()=>prepareEfficientWebHandoff(plan,scope(null),'https://example.invalid',['1280x900'])).toThrow();
});
it('同一路径重复响应断言不能重复使用同一观测',()=>{
  const response={op:'expect-response',path:'/catalog',expected:200,source:'PRD',ref:'AC2',digest:check.digest};
  expect(()=>compileEfficientWeb({...plan,steps:[route,response,fill,response]})).toThrow();
});
