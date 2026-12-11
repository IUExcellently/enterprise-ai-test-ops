import { existsSync,readFileSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { expect,it } from 'vitest';
import { prepareTableCases,readCsv } from '../src/core/table-intake/index.js';

// 合成工程对照。不是企业业务页面，不使用真实账号，不代表浏览器 MCP 已验收。
const HTML='<!doctype html><html lang="zh"><meta charset="utf-8"><title>合成目录</title>'+
  '<button type="button" id="open">打开示例目录</button><section hidden aria-label="示例目录">'+
  '<button type="button" id="choose">选中北风助手</button></section>'+
  '<label>输入框<input readonly></label><button type="button" id="send">发送消息</button>'+
  '<script src="/market.js"></script></html>';
const app=(fault:boolean)=>"const section=document.querySelector('section');"+
  "document.querySelector('#open').onclick=()=>{history.pushState(null,'','/market');section.hidden=false};"+
  "document.querySelector('#choose').onclick=()=>{document.querySelector('input').value="+JSON.stringify(fault?'南风助手':'北风助手')+";section.hidden=true};"+
  "document.querySelector('#send').onclick=()=>{fetch('/send',{method:'POST'})}";

const useChrome=process.env.TESTOPS_ENGINEERING_CHROME==='1';
it.skipIf(!useChrome&&!existsSync(chromium.executablePath()))('真实 Chromium 双视口：选中、校验、停止；故障可检出、恢复复跑，不触发发送',async()=>{
  const source=readFileSync(new URL("../examples/spreadsheet-market/cases.csv",import.meta.url));
  const mapping=readFileSync(new URL("../examples/spreadsheet-market/mapping.json",import.meta.url));
  const intake=prepareTableCases(source,mapping,[readCsv(source)],"2026-12-11T00:00:00Z");
  const draft=JSON.parse(Buffer.from(intake.entries[0]!.bytes).toString("utf8")) as {steps:{action:string;expected:string}[]};
  expect(draft.steps).toEqual([
    {id:"step-1",action:"打开示例目录",expected:"目录可见"},
    {id:"step-2",action:"选中北风助手",expected:"输入框显示北风助手"},
  ]);
  expect(intake.summary.excludedSteps).toBe(1);
  const reference=draft.steps[1]!.expected.slice("输入框显示".length);
  const browser=await chromium.launch({headless:true,...(useChrome?{channel:'chrome'}:{})});
  try {
    for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
      for(const fault of [false,true,false]){
        const context=await browser.newContext({viewport,deviceScaleFactor:1,serviceWorkers:'block'});
        const seen:string[]=[],unexpected:string[]=[];
        try {
          await context.route('**/*',async route=>{
            const req=route.request(), url=new URL(req.url());
            const request=req.method()+' '+url.pathname;
            seen.push(request);
            if(url.origin!=='http://127.0.0.1:9' || req.method()!=='GET' || !['/','/market.js'].includes(url.pathname)){
              unexpected.push(request);await route.abort();return;
            }
            if(url.pathname==='/')await route.fulfill({contentType:'text/html; charset=utf-8',body:HTML});
            else await route.fulfill({contentType:'text/javascript; charset=utf-8',body:app(fault)});
          });
          const page=await context.newPage();
          await page.goto('http://127.0.0.1:9/');
          expect(await page.evaluate(()=>{const w=globalThis as unknown as {innerWidth:number;innerHeight:number;devicePixelRatio:number};return {width:w.innerWidth,height:w.innerHeight,dpr:w.devicePixelRatio};})).toEqual({...viewport,dpr:1});
          await page.getByRole('button',{name:draft.steps[0]!.action,exact:true}).click();
          expect(new URL(page.url()).pathname).toBe('/market');
          await page.getByRole('button',{name:draft.steps[1]!.action,exact:true}).click();
          const actual=await page.getByRole('textbox',{name:'输入框',exact:true}).inputValue();
          expect(actual===reference).toBe(!fault);
          expect(actual).toBe(fault?'南风助手':'北风助手');
          // 终点后不再操作应用。所有出站流量由测试路由拦截，出现未声明请求即失败。
          expect(seen).toEqual(['GET /','GET /market.js']);
          expect(unexpected).toEqual([]);
        } finally { await context.close(); }
      }
    }
  } finally { await browser.close(); }
},30000);
