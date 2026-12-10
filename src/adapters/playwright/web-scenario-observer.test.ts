import { chromium } from 'playwright-core';
import {expect,it,vi} from 'vitest';
import {makeWebScenarioReview} from '../../core/generation/web-scenario-review.js';
import {projectWebScenarioObservation} from '../../core/run/web-scenario-observation.js';
import {observeWebScenario,type ScenarioExchange,type ScenarioFailurePng} from './web-scenario-observer.js';

const origin='http://127.0.0.1:43977', target=origin+'/list', viewports=['375x900','1280x900'];
const encode=(v:unknown)=>Buffer.from(JSON.stringify(v));
const routes=[{method:'GET',path:'/list',redirect:null},{method:'GET',path:'/form',redirect:null},
  {method:'POST',path:'/submit',redirect:'/list'}];
const scopeBytes=encode({scopeVersion:1,routes});
const planBytes=encode({scenarioVersion:1,steps:[
  {op:'navigate',path:'/form'},
  {op:'fill',role:'textbox',name:'Sample',value:'Synthetic'},
  {op:'expect-value',role:'textbox',name:'Sample',value:'Synthetic'},
  {op:'submit',name:'Apply',method:'POST',path:'/submit'},
  {op:'expect-text',role:'heading',name:'Done',value:'Done'},
  {op:'expect-no-horizontal-overflow',toleranceCssPx:0},
]});
const evidence='summary' as const;
const review=makeWebScenarioReview(planBytes,scopeBytes,target,viewports,evidence);
const input={planBytes,scopeBytes,target,viewports,evidence,expectedReviewDigest:review.reviewDigest,viewport:{width:375,height:900},timeoutMs:8000};
it('绑定漂移在打开任何浏览器上下文前拒绝',async()=>{
  const browser={newContext:vi.fn()};
  const exchange=vi.fn();
  await expect(observeWebScenario(browser,{...input,expectedReviewDigest:'bad'},{exchange,allowPost:()=>false})).rejects.toThrow('scenario-scope-mismatch');
  await expect(observeWebScenario(browser,{...input,viewport:{width:900,height:900}},{exchange,allowPost:()=>false})).rejects.toThrow('scenario-scope-mismatch');
  expect(browser.newContext).not.toHaveBeenCalled();
  expect(exchange).not.toHaveBeenCalled();
});

const wrap=(s:string)=>'<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0}</style></head><body>'+s+'</body></html>';
const online=process.env.TESTOPS_SCENARIO_WORKER_PROBE==='1'?it:it.skip;
online('离线真实 Chromium：固定 GET/POST/303 顺序，布局产生独立通过和失败',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    for(const width of [375,1280]){
      const log:string[]=[];
      const exchange:ScenarioExchange=async ({method,url,body})=>{
        await Promise.resolve();
        log.push(method+' '+url);
        if(url===origin+'/form')return {status:200,html:wrap('<form action="/submit" method="post"><label>Sample<input name="sample"></label><button>Apply</button></form>')};
        if(url===origin+'/submit'){
          expect(body).toBe('sample=Synthetic');
          return {status:303,location:'/list'};
        }
        if(url===target)return {status:200,html:wrap('<h1>Done</h1><section style="width:500px">Synthetic</section>')};
        throw Error('超范围的工程传输');
      };
      const receipt=await observeWebScenario(browser,{...input,viewport:{width,height:900}},
        {exchange,allowPost:(step,f)=>step===4&&JSON.stringify(f)==='[["sample","Synthetic"]]' });
      expect(log).toEqual(['GET '+origin+'/form','POST '+origin+'/submit','GET '+target]);
      expect(receipt.error).toBeUndefined();
      expect(receipt.outcome).toBe(width===375?'failed':'passed');
      expect(receipt.steps[4]).toMatchObject({status:'passed',outcome:'match'});
      expect(receipt.steps[5]).toMatchObject({status:width===375?'failed':'passed',layout:{overflowPx:width===375?125:0}});
      const projected=projectWebScenarioObservation(encode(receipt),review,{width,height:900},{startTime:'2026-12-10T00:00:00Z',duration:300});
      expect(projected.report.status).toBe(width===375?'failed':'passed');
      expect(JSON.stringify(receipt)).not.toMatch(/Synthetic|<|127\.0\.0\.1/);
    }
  }finally{await browser.close();}
},22000);
online('离线真实 Chromium：未知目标重定向、隐含提交字段及额外请求无法进入传输',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    for(const mode of ['redirect','field','resource']){
      const log:string[]=[];
      const receipt=await observeWebScenario(browser,input,{
        allowPost:(_,entries)=>entries.length===1&&entries[0]?.[0]==='sample',
        exchange:async ({url,method})=>{
          await Promise.resolve();log.push(method+' '+url);
          if(url===origin+'/form')return {status:200,html:wrap('<form action="/submit" method="post"><label>Sample<input name="sample"></label>'+
            (mode==='field'?'<input type="hidden" name="unexpected" value="value">':'')+
            '<button>Apply</button></form>'+(mode==='resource'?'<iframe src="http://127.0.0.1:43977/other"></iframe>':''))};
          return {status:303,location:'/unapproved'};
        },
      });
      expect(receipt.outcome).toBe('indeterminate');
      expect(receipt.error).toBe('request-denied');
      expect(log).toEqual(mode==='redirect'?['GET '+origin+'/form','POST '+origin+'/submit']:['GET '+origin+'/form']);
      expect(receipt.steps.at(-1)?.status).toBe('not-run');
      expect(JSON.stringify(receipt)).not.toContain('unexpected');
    }
  }finally{await browser.close();}
},24000);

online('离线真实 Chromium：只有绑定本视口的明确失败可交出 PNG，收图失败不改变断言',async()=>{
  const browser=await chromium.launch({headless:true});
  try{
    const steps=[{op:'navigate',path:'/form'},{op:'expect-text',role:'heading',name:'Record',value:'Approved'}];
    const bytes=encode({scenarioVersion:1,steps});
    const material=makeWebScenarioReview(bytes,scopeBytes,target,viewports,'failure-screenshot');
    const config={...input,planBytes:bytes,evidence:'failure-screenshot' as const,expectedReviewDigest:material.reviewDigest};
    const take=vi.fn<(ev:ScenarioFailurePng)=>void>();
    const capture={planDigest:material.planDigest,reviewDigest:material.reviewDigest,viewport:input.viewport,onFailurePng:take};
    const transport=(val:string)=>({allowPost:()=>false,exchange:()=>Promise.resolve({status:200 as const,html:wrap('<h1 aria-label="Record">'+val+'</h1>')})});
    await expect(observeWebScenario(browser,config,transport('No'),{...capture,planDigest:'wrong'})).rejects.toThrow('capture-scope');
    expect((await observeWebScenario(browser,config,transport('Approved'),capture)).outcome).toBe('passed');
    expect(take).not.toHaveBeenCalled();
    expect((await observeWebScenario(browser,config,transport('No'),capture)).outcome).toBe('failed');
    expect(take).toHaveBeenCalledTimes(1);
    expect(take.mock.calls[0]?.[0]).toMatchObject({step:2,viewport:input.viewport,planDigest:material.planDigest,reviewDigest:material.reviewDigest});
    expect(Buffer.isBuffer(take.mock.calls[0]?.[0].png)).toBe(true);
    take.mockImplementation(()=>{throw Error('合成接收器拒绝');});
    expect((await observeWebScenario(browser,config,transport('No'),capture)).outcome).toBe('failed');
  }finally{await browser.close();}
},20000);
