import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright-core';
import {expect,it} from 'vitest';
import {observeTableCore} from './table-core-observer.js';
import {isTableObservation} from '../../core/run/table-evidence.js';

// 工程替身：独立静态页面，不加载正式工作簿、Vue 目录、历史证据或市场业务环境。
it.skipIf(process.env.TESTOPS_TABLE_CORE_PROBE!=='1')('真实 Chrome 对照观测、截图授权与来源拒绝',async()=>{
  let wrong=false,forbidden=false,owner=true,escaped=0;
  const html='<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><button id="open">打开示例目录</button><main hidden><h1>示例目录</h1><button id="pick">选中北风助手</button><input aria-label="输入框"></main><script src="/assets/index-engineer.js"></script>';
  const js="fetch('/api/experts').then(r=>r.json()).then(d=>{document.querySelector('#open').onclick=()=>document.querySelector('main').hidden=false;document.querySelector('#pick').onclick=()=>{document.querySelector('input').value=d.label;if(d.forbidden)fetch('/not-approved')}})";
  const server=createServer((req,res)=>{
    if(req.url==='/api/experts')res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({label:wrong?'工程替身':'北风助手',forbidden}));
    else if(req.url==='/')res.writeHead(200,{'content-type':'text/html'}).end(html);
    else if(req.url==='/assets/index-engineer.js')res.writeHead(200,{'content-type':'text/javascript'}).end(js);
    else{escaped++;res.writeHead(404).end();}
  });
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const addr=server.address();if(!addr||typeof addr==='string')throw Error();
    const allowedAssets=[['/',html],['/assets/index-engineer.js',js]].map(([p,b])=>({path:p!,sha256:createHash('sha256').update(b!).digest('hex')}));
    const go=(mobile:boolean,allowFailureScreenshot:boolean)=>observeTableCore(browser,{ownsListener:()=>owner&&server.listening,target:'http://127.0.0.1:'+addr.port,configuration:mobile?'mobile':'desktop',viewport:mobile?{width:390,height:844}:{width:1440,height:900},allowedAssets,allowFailureScreenshot,timeoutMs:6000});
    const ok=await go(false,true);expect(ok.outcome).toBe('passed');expect(ok.screenshot).toBeUndefined();
    expect(isTableObservation(ok.observation!,{id:'desktop',width:1440,height:900,touch:false},true)).toBe(true);
    wrong=true;const fail=await go(true,true);expect(fail.matched).toEqual([true,false]);expect(fail.screenshot?.readUInt32BE(16)).toBe(390);
    expect(isTableObservation(fail.observation!,{id:'mobile',width:390,height:844,touch:true},false)).toBe(true);
    const noPng=await go(false,false);expect(noPng.outcome).toBe('failed');expect(noPng.screenshot).toBeUndefined();
    forbidden=true;const bad=await go(true,true);expect(bad.outcome).toBe('blocked');expect(bad.observation).toBeUndefined();expect(bad.screenshot).toBeUndefined();expect(escaped).toBe(0);
    owner=false;expect((await go(false,true)).outcome).toBe('blocked');
  }finally{await browser.close();server.closeAllConnections();await new Promise<void>(resolve=>server.close(()=>resolve()));}
},45000);
