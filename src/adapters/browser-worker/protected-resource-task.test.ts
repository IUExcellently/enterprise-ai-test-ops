import {expect,it} from 'vitest';
import type {Browser} from 'playwright-core';
import type {ProtectedTaskHost} from './protected-browser-task.js';
import {protectedResourceContract,runProtectedResourceTask} from './protected-resource-task.js';

const task={...protectedResourceContract,task:'a'.repeat(32),permit:'sha256:'+'1'.repeat(64),timeoutMs:600};
const host:ProtectedTaskHost={verifyTask(){throw Error('缺少批准');},verifyBoundary(){throw Error('未经核验');},withBrowser(){throw Error('不应开浏览器');}};
it('不允许改变目的、清单、运行预算或新增 URL',async()=>{
  for(const bad of [{target:'synthetic-personnel-search'},{plan:task.permit},{policy:task.permit},{url:'不可接受'},{timeoutMs:15001}]){
    await expect(runProtectedResourceTask(host,{...task,...bad},new AbortController().signal)).rejects.toThrow('protected-resource-task-rejected');
  }
  await expect(runProtectedResourceTask(host,task,new AbortController().signal)).rejects.toThrow('缺少批准');
});
it('已取消任务不请求宿主',async()=>{
  await expect(runProtectedResourceTask(host,task,AbortSignal.abort(Error('取消')))).rejects.toThrow('取消');
});
it('宿主必须在建页和启动 HTTP 中介之前核验实际进程',async()=>{
  const lease:ProtectedTaskHost={...host,verifyTask(){},withBrowser(_sig,go){return go({} as Browser);}};
  await expect(runProtectedResourceTask(lease,task,new AbortController().signal)).rejects.toThrow('未经核验');
});

// 纯工程替身：确保传输仅从宿主选取，未批准路径在触及回环中介前即被阻断。
import type {ProtectedResourceHost} from './protected-resource-task.js';
import type {Route} from 'playwright-core';
it('自定义宿主传输也无法通过任务帧扩大资源清单；受阻后释放 Context',async()=>{
  const frame={url:()=>'about:blank'};
  const calls:string[]=[];
  let routeHandler:((route:Route)=>Promise<void>)|undefined,created=false;
  const page={mainFrame:()=>frame,frames:()=>[frame],url:()=>'about:blank',on:()=>{},isClosed:()=>false,
    evaluate:()=>Promise.resolve([1280,720,1]),goto:async()=>{
      if(!routeHandler)throw Error('缺少路由');
      await routeHandler({
        request:()=>({url:()=>'https://synthetic.test.invalid/other',method:()=>'GET',resourceType:()=>'document',
          frame:()=>frame,redirectedFrom:()=>null,postData:()=>null}),abort:()=>{calls.push('abort');return Promise.resolve();},
      } as unknown as Route);
    }};
  const ctx={browser:():Browser=>browser,pages:()=>[page],on:()=>{},newPage:()=>Promise.resolve(page),
    close:()=>{calls.push('close');return Promise.resolve();},routeWebSocket:()=>Promise.resolve(),
    route:(_pattern:string,handler:(route:Route)=>Promise<void>)=>{routeHandler=handler;return Promise.resolve();}};
  const browser={contexts:()=>created?[ctx]:[],isConnected:()=>true,newContext:()=>{created=true;return Promise.resolve(ctx);}} as unknown as Browser;
  const lease:ProtectedResourceHost={verifyTask(){},verifyBoundary(){},withBrowser(_sig,use){return use(browser);},
    async withApprovedOwnedHandoff(use){calls.push('host-mediator');
      const outcome=await use(()=>{throw Error('不得取件');});return {outcome,mediatorHttpRequests:0,serverRequests:0,transferredBytes:0};}};
  await expect(runProtectedResourceTask(lease,task,new AbortController().signal)).rejects.toThrow('protected-resource-task-rejected');
  expect(calls).toEqual(['host-mediator','abort','close']);
});

it('工程替身四资源完整时接受，冻结 SHA 漂移则终止而非继续操作',async()=>{
 const base='https://synthetic.test.invalid';
 const samples:Record<string,[string,string,string]>={
  '/':['document','text/html; charset=utf-8','<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/style.css"><main><button type="button">查阅状态</button><output aria-live="polite">未读取</output></main><script src="/app.js" defer></script>'],
  '/style.css':['stylesheet','text/css; charset=utf-8','main{display:grid;gap:13px}'],
  '/app.js':['script','text/javascript; charset=utf-8',"document.querySelector('button').onclick=async()=>{const v=await (await fetch('/state.json')).json();document.querySelector('output').textContent=v.label;history.replaceState(null,'','#state')}"],
  '/state.json':['fetch','application/json; charset=utf-8','{"label":"合成就绪"}'],
 };
 async function exercise(badCss:boolean){
  let created=false,url='about:blank',label='未读取',fulfilled=0,pulls=0,size=0,closed=0;
  const frame={url:()=>url};
  let navigate:((f:typeof frame)=>void)|undefined,routeHandler:((r:Route)=>Promise<void>)|undefined;
  const request=async(path:string)=>{
   if(!routeHandler)throw Error('路由未登记');
   await routeHandler({request:()=>({frame:()=>frame,method:()=>'GET',resourceType:()=>samples[path]![0],url:()=>base+path,redirectedFrom:()=>null,postData:()=>null}),
    fulfill:()=>{fulfilled++;return Promise.resolve();},abort:()=>Promise.resolve()} as unknown as Route);
  };
  const page={isClosed:()=>false,url:()=>url,mainFrame:()=>frame,frames:()=>[frame],on:(ev:string,fn:(f:typeof frame)=>void)=>{if(ev==='framenavigated')navigate=fn;},
   evaluate:()=>Promise.resolve([1280,720,1]),goto:async()=>{await request('/');url=base+'/';navigate?.(frame);await request('/style.css');await request('/app.js');},
   locator:()=>({evaluate:()=>Promise.resolve('13px'),count:()=>Promise.resolve(1),textContent:()=>Promise.resolve(label)}),
   getByRole:()=>({count:()=>Promise.resolve(1),click:async()=>{await request('/state.json');url=base+'/#state';navigate?.(frame);label='合成就绪';}}),waitForURL:()=>Promise.resolve()};
  const ctx={browser:():Browser=>browser,pages:()=>[page],on:()=>{},newPage:()=>Promise.resolve(page),close:()=>{closed++;return Promise.resolve();},
   routeWebSocket:()=>Promise.resolve(),route:(_pattern:string,fn:(r:Route)=>Promise<void>)=>{routeHandler=fn;return Promise.resolve();}};
  const browser={contexts:()=>created?[ctx]:[],isConnected:()=>true,newContext:()=>{created=true;return Promise.resolve(ctx);}} as unknown as Browser;
  const lease:ProtectedResourceHost={verifyTask(){},verifyBoundary(){},withBrowser(_sig,use){return use(browser);},async withApprovedOwnedHandoff(use){
   const outcome=await use(r=>{const path=new URL(r.url).pathname,s=samples[path]!;const body=Buffer.from(badCss&&path==='/style.css'?s[2].replace('13px','99px'):s[2]);
    pulls++;size+=body.length;return Promise.resolve({body,contentType:s[1]});});
   return {outcome,mediatorHttpRequests:pulls,serverRequests:pulls,transferredBytes:size};
  }};
  if(badCss){await expect(runProtectedResourceTask(lease,task,new AbortController().signal)).rejects.toThrow();expect(fulfilled).toBe(1);}
  else{const r=await runProtectedResourceTask(lease,task,new AbortController().signal);
   expect(r).toMatchObject({outcome:{matchedBrowserRequests:4,fulfilledResources:4,cssComputed:true,asyncStateChanged:true},transferredBytes:510,nativeRun:null,evidenceCount:0});
   expect(fulfilled).toBe(4);}
  expect(closed).toBe(1);
 }
 await exercise(false);await exercise(true);
});
