import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {performance} from 'node:perf_hooks';
import {chromium} from 'playwright-core';
import {expect,it} from 'vitest';
import {compileSemanticBatch,runSemanticBatch} from '../src/adapters/browser-worker/efficient-batch.js';
import {prepareProtectedSemantic} from '../src/adapters/browser-worker/protected-semantic.js';
import {canonicalJson} from '../src/core/assets/digest.js';
import {dispatchFixtureBytes} from '../src/adapters/playwright/dispatch-fixture.js';
import {dispatchWrapper,dispatchArgs,dispatchHash} from '../src/adapters/playwright/reviewed-dispatch-executor.js';

// 已知合成对照，非盲测。预期固定，不从页面或故障标记反推。
const plan=[{from:'自取',to:'配送',visible:true,required:true},{from:'配送',to:'自取',visible:false,required:false}] as const;
const samples=['normal','fault','recovery'] as const;
type Mode='stepwise-local-policy'|'compiled';
const modes:Mode[]=['stepwise-local-policy','compiled'];
type Row={mode:Mode;ms:number;policyCalls:number;detected:boolean;scenario:typeof samples[number]};
function summarize(rows:Row[]){
  return modes.map(mode=>{
    const data=rows.filter(r=>r.mode===mode);
    const times=data.map(r=>r.ms).sort((a,b)=>a-b);
    const faults=data.filter(r=>r.scenario==='fault');
    const controls=data.filter(r=>r.scenario!=='fault');
    if(!faults.length||!controls.length)throw Error('缺少对照');
    return {mode,cases:data.length,ms:times.reduce((a,b)=>a+b,0),medianMs:(times[Math.floor(times.length/2)]!+times[Math.floor((times.length-1)/2)]!)/2,
      policyCalls:data.reduce((a,b)=>a+b.policyCalls,0),modelCalls:0,modelTokens:null,modelMs:null,
      knownFaultDetection:faults.filter(r=>r.detected).length/faults.length,
      falsePositive:controls.filter(r=>r.detected).length/controls.length,
      correctOutcomeRate:data.filter(r=>r.detected===(r.scenario==='fault')).length/data.length};
  });
}
it('缺少任一模式的正负对照时拒绝给出比较',()=>{expect(()=>summarize([])).toThrow('缺少对照');});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_BATCH_ENGINEERING!=='1')('同一离线 Chrome 夹具交错比较逐步结构读取和预编排，不产生正式运行',async()=>{
  const root=await mkdtemp('/private/tmp/testops-batch-bench-');
  try{
    const wrapper=join(root,'chrome');
    await writeFile(wrapper,dispatchWrapper,{mode:0o700,flag:'wx'});
    const browser=await chromium.launch({executablePath:wrapper,timeout:8000,env:{HOME:root,TMPDIR:root,PATH:'/usr/bin:/bin'},args:[...dispatchArgs]});
    try{
      const rows:Row[]=[];
      let network=0;
      for(let repeat=0;repeat<4;repeat++)for(const scenario of samples){
        const bytes=dispatchFixtureBytes(scenario);
        for(const mode of repeat%2?[...modes].reverse():modes){
          const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:1280,height:720}});
          try{
            await ctx.route('**/*',route=>{network++;return route.abort();});
            const page=await ctx.newPage();
            page.setDefaultTimeout(1500);
            await page.setContent(bytes.toString('utf8'));
            let policyCalls=0,detected=false;
            const start=performance.now();
            const field=page.getByLabel('配送地点',{exact:true});
            const control=page.getByLabel('交接方式',{exact:true});
            for(const step of plan){
              if(await control.inputValue()!==step.from)throw Error('前置状态不符');
              if(mode==='stepwise-local-policy'){
                // 每步重读当前结构并本地决策；不模拟模型等待，不把策略请求计为模型请求。
                const choices=await control.getByRole('option',{includeHidden:true}).allTextContents();
                policyCalls++;
                if(choices.filter(x=>x===step.to).length!==1)throw Error('选项不可判定');
              }
              await control.selectOption({label:step.to});
              if(await control.inputValue()!==step.to||await field.count()!==1)throw Error('操作不可判定');
              const visible=await field.isVisible(),required=await field.getAttribute('required')!==null;
              if(visible!==step.visible||required!==step.required){detected=true;break;}
            }
            rows.push({mode,scenario,ms:performance.now()-start,policyCalls,detected});
          }finally{await ctx.close();}
        }
      }
      const summary=summarize(rows);
      console.log(JSON.stringify({kind:'engineering-only',browser:browser.version(),network,
        fixtureHashes:samples.map(s=>dispatchHash(dispatchFixtureBytes(s))),summary}));
      expect(network).toBe(0);
      for(const result of summary)expect(result).toMatchObject({cases:12,knownFaultDetection:1,falsePositive:0,correctOutcomeRate:1});
      expect(summary.map(s=>s.policyCalls)).toEqual([20,0]);
    }finally{await browser.close();}
  }finally{await rm(root,{recursive:true,force:true});}
},60000);


it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_BATCH_ENGINEERING!=='1')(
  '新编译器与受限执行器在同一禁网工程 Chrome 页面预编排实际操作',async()=>{
  const root=await mkdtemp('/private/tmp/testops-compiled-batch-');
  try{
    const wrapper=join(root,'chrome');
    await writeFile(wrapper,dispatchWrapper,{mode:0o700,flag:'wx'});
    const browser=await chromium.launch({executablePath:wrapper,timeout:8000,env:{HOME:root,TMPDIR:root,PATH:'/usr/bin:/bin'},args:[...dispatchArgs]});
    try{
      const ctx=await browser.newContext({offline:true,serviceWorkers:'block',viewport:{width:1280,height:720}});
      const input={catalog:{id:'Synthetic TestOps',tabs:['A','B'],field:'Mode',options:['X','Y']},
        steps:[{kind:'tab',from:'A',to:'B'},{kind:'option',from:'X',to:'Y'}],
        expectations:[{source:'UED',ref:'UI1',expected:'B'},{source:'PRD',ref:'AC1',expected:'Y'}]};
      const compiled=compileSemanticBatch(input);
      const prepared=prepareProtectedSemantic(Buffer.from(canonicalJson(compiled.catalog)),Buffer.from(canonicalJson(compiled.steps)));
      let network=0;
      await ctx.route('**/*',route=>{network++;return route.abort();});
      const page=await ctx.newPage();
      await page.goto(prepared.url,{timeout:3000});
      expect(await runSemanticBatch(page,input,compiled.batchDigest,AbortSignal.timeout(5000),active=>{
        if(active!==page||network!==0)throw Error('工程边界不符');
      })).toMatchObject({status:'Passed',observed:[true,true],remaining:0,modelCalls:0,
        formalReady:false,nativeRun:null,evidenceCount:0});
      expect(network).toBe(0);
      await ctx.close();
    }finally{await browser.close();}
  }finally{await rm(root,{recursive:true,force:true});}
},30000);
