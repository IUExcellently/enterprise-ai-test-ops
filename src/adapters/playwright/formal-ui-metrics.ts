import {createHash} from 'node:crypto';
import {isJointPersonnelMode} from '../../core/ui-reference/personnel-scenario.js';
import {ownedPersonnelScenarioBytes} from './personnel-joint-fixture.js';
import type {Page} from 'playwright-core';
import {reviewedFixtureBytes} from './reviewed-dispatch-assets.js';
import {preflightFormalUi,type FormalMetric,type FormalUiInputs} from '../../core/ui-reference/formal-preflight.js';

/** 内部受信工作器入口：调用者必须拥有独立获准的运行会话；此处不创建页面、不导航，不输出附件。 */
export async function observeOwnedPersonnelMetrics(page:Page,input:FormalUiInputs,checkHostScope:()=>void){
  const plan=preflightFormalUi(input),mode=plan.mode;
  if(mode!=='normal'&&mode!=='fault'&&mode!=='recovery'&&!isJointPersonnelMode(mode))throw Error('formal-ui-mode');
  const bytes=isJointPersonnelMode(mode)?ownedPersonnelScenarioBytes(mode):reviewedFixtureBytes(mode,'synthetic-personnel-search'),digest='sha256:'+createHash('sha256').update(bytes).digest('hex');
  const url='data:text/html;base64,'+bytes.toString('base64'),r=plan.context.render;
  const deadline=performance.now()+plan.maxDurationMs;
  const stop=()=>{checkHostScope();if(performance.now()>=deadline||page.url()!==url||page.frames().length!==1||digest!==plan.pins.targetDigest||
    'chromium-'+page.context().browser()?.version()!==r.browser)throw Error('formal-ui-target-drift');};
  stop();
  // 一次页面求值完成上下文及整组指标核对，避免多轮读取混合不同页面状态。
  const observed=await page.evaluate(({width,height,language,assertions})=>{
    type E={value?:string;getBoundingClientRect:()=>{width:number;height:number}};
    const w=globalThis as unknown as {innerWidth:number;innerHeight:number;devicePixelRatio:number;scrollX:number;scrollY:number;
      matchMedia:(s:string)=>{matches:boolean};visualViewport:{scale:number};
      getComputedStyle:(e:E)=>{getPropertyValue:(s:string)=>string};
      document:{documentElement:{lang:string};querySelectorAll:(s:string)=>ArrayLike<E>}};
    if(w.innerWidth!==width||w.innerHeight!==height||w.devicePixelRatio!==1||w.scrollX!==0||w.scrollY!==0||
      w.visualViewport.scale!==1||w.document.documentElement.lang!==language||!w.matchMedia('(prefers-reduced-motion: reduce)').matches||
      !w.matchMedia('(prefers-color-scheme: light)').matches)throw Error('formal-ui-render-context');
    // 固定第一方页面和只读初始状态；不采集输入文本、页面摘要、DOM 或截图。
    if(w.document.querySelectorAll('main label input[type="search"]')[0]?.value!==''||
      w.document.querySelectorAll('main ul[aria-label="查询结果"] li:not([hidden])').length!==3)throw Error('formal-ui-state');
    return assertions.map(a=>{
      const list=w.document.querySelectorAll(a.actualId==='searchbox'?'main label input[type="search"]':'main ul[aria-label="查询结果"]');
      if(list.length!==1||!list[0])throw Error('formal-ui-mapping');
      const e=list[0],metric:FormalMetric=a.metric;
      const value=metric==='width'||metric==='height'?e.getBoundingClientRect()[metric]:w.getComputedStyle(e).getPropertyValue(metric);
      if(typeof value==='string'&&!/^\d+(?:\.\d+)?px$/u.test(value))throw Error('formal-ui-unit');
      const actual=typeof value==='number'?value:Number(value.slice(0,-2));
      if(!Number.isFinite(actual)||actual<0)throw Error('formal-ui-value');
      return {id:a.id,stepId:a.stepId,actualId:a.actualId,metric,actual,unit:'css-px' as const};
    });
  },{width:r.width,height:r.height,language:r.language,assertions:plan.assertions});
  stop();
  if(!Array.isArray(observed)||observed.length!==plan.assertions.length||observed.some((v,i)=>{
    const a=plan.assertions[i]!;
    return !v||Object.keys(v).sort().join(',')!=='actual,actualId,id,metric,stepId,unit'||v.id!==a.id||v.stepId!==a.stepId||
      v.actualId!==a.actualId||v.metric!==a.metric||v.unit!=='css-px'||!Number.isFinite(v.actual)||v.actual<0;
  }))throw Error('formal-ui-metrics-boundary');
  return {mode,targetDigest:digest,observed,formalGate:'not-run' as const,nativeRunId:null};
}
