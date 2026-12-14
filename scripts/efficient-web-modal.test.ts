import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {expect,it} from 'vitest';
import {runEfficientWeb} from '../src/adapters/browser-worker/efficient-web.js';
import {withFixedDocument} from '../src/adapters/playwright/synthetic-fixed-document.js';
import {compileEfficientWeb,verifyEfficientWebSources,type EfficientWebPlan,type EfficientWebTarget} from '../src/core/generation/efficient-web.js';
import {compareEfficientUi,prepareEfficientUi} from '../src/core/ui-reference/efficient-web-ui.js';

const pilot=new URL('../examples/independent-modal-pilot/',import.meta.url);
const sha=(b:Buffer)=>'sha256:'+createHash('sha256').update(b).digest('hex');
const id=(name:string):EfficientWebTarget=>({by:'testid',name});

it.runIf(process.platform==='darwin'&&process.env.TESTOPS_EFFICIENT_WEB_MODAL==='1')(
  '合成偏好设置：复选框、取消、Escape、真实样式及故障停步',async()=>{
  const [prd,geometry,original]=await Promise.all([
    readFile(new URL('requirements.md',pilot)),readFile(new URL('geometry.json',pilot)),
    readFile(new URL('public/index.html',pilot)),
  ]);
  const cite=(ref:string)=>({source:'PRD' as const,ref,digest:sha(prd)});
  const plan:EfficientWebPlan={version:1,caseId:'tc-synthetic-modal',steps:[
    {op:'click',target:id('settings')},
    {op:'expect-visible',target:id('dialog'),expected:true,...cite('AC-01')},
    {op:'expect-checked',target:id('notice'),expected:false,...cite('AC-01')},
    {op:'check',target:id('notice')},
    {op:'expect-checked',target:id('notice'),expected:true,...cite('AC-02')},
    {op:'expect-visible',target:id('hint'),expected:true,...cite('AC-02')},
    {op:'uncheck',target:id('notice')},
    {op:'expect-checked',target:id('notice'),expected:false,...cite('AC-02')},
    {op:'expect-visible',target:id('hint'),expected:false,...cite('AC-02')},
    {op:'press',key:'Escape',target:id('notice')},
    {op:'expect-visible',target:id('dialog'),expected:false,...cite('AC-03')},
    {op:'expect-visible',target:id('settings'),expected:true,source:'UED',ref:'UI-01',digest:sha(geometry)},
  ]};
  const compiled=compileEfficientWeb(plan);
  expect(verifyEfficientWebSources(compiled.plan,[{source:'PRD',bytes:prd},{source:'UED',bytes:geometry}]))
    .toMatchObject({matchedDocuments:2,formalReady:false});
  const binding={planDigest:compiled.planDigest,step:12};
  const prepared=prepareEfficientUi(plan,geometry,binding);
  const rounds=[];
  for(const variant of ['normal','fault','recovery'] as const){
    const document=variant==='fault'?Buffer.from(original.toString('utf8').replace('hint.hidden = !notice.checked','hint.hidden = true')):original;
    const result=await withFixedDocument(document,AbortSignal.timeout(12000),async(page,browser,viewport,guard)=>{
      const start=performance.now();
      const execution=await runEfficientWeb(page,plan,compiled.planDigest,AbortSignal.timeout(8500),guard);
      const elapsedMs=performance.now()-start;
      if(variant==='fault'){
        expect(execution).toMatchObject({status:'Failed',completed:6,remaining:6,modelCalls:0,nativeRun:null,evidenceCount:0});
        expect(execution.observed).toEqual([true,true,true,false]);
        return {variant,status:execution.status,elapsedMs,browser,ui:'not-run'};
      }
      expect(execution).toMatchObject({status:'Passed',completed:12,remaining:0,modelCalls:0,nativeRun:null,evidenceCount:0});
      guard();
      // 固定自有夹具，仅提取候选尺寸和字号，不保存 DOM/截图。
      const measured=await page.getByTestId('settings').evaluate(el=>{
        const node=el as unknown as {getBoundingClientRect:()=>{width:number;height:number}};
        const env=globalThis as unknown as {getComputedStyle:(x:unknown)=>{fontSize:string}};
        const rect=node.getBoundingClientRect();
        return {width:rect.width,height:rect.height,fontSize:env.getComputedStyle(el).fontSize};
      });
      guard();
      expect(measured).toEqual({width:144,height:44,fontSize:'16px'});
      expect(compareEfficientUi(plan,geometry,binding,{bindingDigest:prepared.bindingDigest,viewport,actual:measured.width}))
        .toMatchObject({status:'match'});
      return {variant,status:execution.status,elapsedMs,browser,ui:'engineering-match',measured};
    });
    rounds.push(result);
  }
  console.log(JSON.stringify({kind:'engineering-only',planDigest:compiled.planDigest,rounds,formalRun:false,evidenceFiles:0}));
},50000);
