import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {chromium} from 'playwright-core';
import {expect,it} from 'vitest';
import {collectPageGraph,digestPageExploration,validatePageGraph,preparePageExploration} from '../../core/project-page-exploration/index.js';
import {syntheticPageObserver} from './project-page-exploration.js';

it('仅输入地址不访问目标或授予执行权',()=>{
  expect(preparePageExploration('https://example.invalid/')).toMatchObject({authorization:'not-granted',requests:0});
  expect(()=>preparePageExploration('https://example.invalid/?token=test')).toThrow();
});

it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('独立 Chrome：只从可见链接访问已审精确路径，身份页停止，不保留内容',async()=>{
  const seen:string[]=[];
  const server=createServer((req,res)=>{
    seen.push(req.method+' '+req.url);
    res.setHeader('Content-Type','text/html');
    res.end(req.url==='/'?'<a href="/market">market</a><a hidden href="/hidden">hidden</a><a href="/unknown">unknown</a><input data-testid="search" value="PRIVATE"><img src="/photo">':
      req.url==='/market'?'<a href="/identity">next</a>':'<input type="password"><a href="/hidden">skip</a>');
  });
  await new Promise<void>((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
  try{
    const origin='http://127.0.0.1:'+(server.address() as AddressInfo).port;
    const plan={version:1 as const,entry:origin+'/',readOnlyPaths:['/','/market','/identity','/hidden'],testIds:['search'],maxPages:4,maxDepth:3,maxRequests:4,timeoutMs:20000};
    const digest=digestPageExploration(plan);
    const browser=await chromium.launch({channel:'chrome'});
    try{
      const observer=syntheticPageObserver(browser,origin,()=>server.listening);
      const denied=await collectPageGraph(plan,()=>Promise.resolve(false),observer);
      expect(denied.requests).toBe(0);
      const g=await collectPageGraph(plan,(d,p)=>Promise.resolve(d===digest&&plan.readOnlyPaths.includes(p)),observer);
      expect(seen).toEqual(['GET /','GET /market','GET /identity']);
      expect(g.pages.map(p=>p.state)).toEqual(['observed','observed','login-required']);
      expect(g.pages[0]).toMatchObject({viewport:{width:1280,height:900},links:['/market'],controls:[{testId:'search',role:'textbox'}]});
      expect(g.unvisitedAllowed).toEqual(['/hidden']);
      expect(JSON.stringify(g)).not.toContain('PRIVATE');
      await expect(validatePageGraph(plan,g)).resolves.toEqual(g);
      await expect(validatePageGraph(plan,{...g,formal:true})).rejects.toThrow();
      await expect(validatePageGraph(plan,{...g,pages:g.pages.slice(1)})).rejects.toThrow();
    }finally{await browser.close();}
  }finally{await new Promise<void>((ok,fail)=>server.close(e=>e?fail(e):ok()));}
},30000);
