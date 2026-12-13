import {createHash,randomBytes,randomUUID,timingSafeEqual} from 'node:crypto';
import {createServer,request} from 'node:http';
import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

import { dispatchFixtureBytes } from './dispatch-fixture.js';

const host='127.0.0.1',limit=4096;
type Specimen='dispatch'|'workshop';
function specimenBytes(specimen:Specimen){
  if(specimen==='dispatch')return dispatchFixtureBytes('normal');
  if(specimen!=='workshop')throw Error('loopback-specimen-not-approved');
  // 第二个内置应用使用 aria-label、fieldset 及独立业务文案；不读取或接收外部页面内容。
  const script="const s=document.getElementById('where'),x=document.getElementById('desk');s.addEventListener('change',()=>{x.hidden=s.selectedIndex!==1;x.required=!x.hidden});";
  const hash=createHash('sha256').update(script).digest('base64');
  return Buffer.from(`<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'; connect-src 'none'"><main><h1>课程登记</h1><fieldset><legend>上课地点</legend><select id="where" aria-label="参加方式"><option>远程</option><option>到场</option></select></fieldset><aside><input id="desk" aria-label="座位号" hidden></aside></main><script>${script}</script>`);
}
const digest=(x:Buffer|string)=>'sha256:'+createHash('sha256').update(x).digest('hex');
/** 一次性服务和客户都由此函数持有；没有用于传入 URL、脚本、端口、重定向及代理的接口。 */
async function fetchOwned(signal:AbortSignal,specimen:Specimen){
  const doc=specimenBytes(specimen),path='/synthetic/'+specimen;
  signal.throwIfAborted();
  const key=randomBytes(32).toString('hex');
  let accepted=0,attempts=0,port=0;
  const server=createServer({maxHeaderSize:2048,headersTimeout:2000,requestTimeout:2000},(req,res)=>{
    attempts++;
    const token=req.headers['x-fixture-token'];
    if(attempts!==1||req.socket.remoteAddress!==host||req.headers.host!==host+':'+port||req.method!=='GET'||req.url!==path||typeof token!=='string'||Buffer.byteLength(token)!==64||!timingSafeEqual(Buffer.from(token),Buffer.from(key))){res.destroy();return;}
    accepted++;
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Content-Length':doc.length,Connection:'close'});res.end(doc);
  });
  server.maxConnections=1; server.setTimeout(2000,s=>s.destroy());
  try{
    await new Promise<void>((resolve,reject)=>{server.once('error',reject);server.listen({host,port:0,exclusive:true},resolve);});
    const addr=server.address();if(!addr||typeof addr==='string'||addr.address!==host)throw Error('loopback-address-mismatch');
    port=addr.port;
    const bytes=await new Promise<Buffer>((resolve,reject)=>{
      const req=request({hostname:host,port,path,method:'GET',agent:false,headers:{'x-fixture-token':key},signal},res=>{
        res.on('error',reject);
        if(res.statusCode!==200||res.headers['content-length']!==String(doc.length)||res.headers['content-type']!=='text/html; charset=utf-8'||res.headers.location||res.headers['transfer-encoding']){res.destroy(Error('loopback-header-mismatch'));return;}
        const parts:Buffer[]=[];let size=0;
        res.on('data',(part:Buffer)=>{size+=part.length;if(size>limit||size>doc.length){res.destroy(Error('loopback-budget-exceeded'));return;}parts.push(part);});
        res.on('end',()=>{const out=Buffer.concat(parts);if(!res.complete||!out.equals(doc))reject(Error('loopback-document-mismatch'));else resolve(out);});
      });
      req.on('error',reject);req.setTimeout(2000,()=>req.destroy(Error('loopback-request-timeout')));req.end();
    });
    if(accepted!==1||attempts!==1)throw Error('loopback-hit-count');
    return bytes;
  }finally{if(server.listening)await new Promise<void>((resolve,reject)=>{server.close(err=>err?reject(err):resolve());server.closeAllConnections();});}
}
/** 进程真实 HTTP 读取后先关闭服务。浏览器只接收完整性核对过的内存文档，不能直接联网。 */
export interface LoopbackOptionTicket {sessionId:string;targetId:string;stateId:string;observationId:string;controlId:string;optionId:string}
export async function runSyntheticLoopbackObservation(shutdown?:AbortSignal,choose?:(proposal:{ticket:LoopbackOptionTicket;controlLabel:string;optionLabel:string;fieldLabel:string;visible:boolean;required:boolean},signal:AbortSignal)=>Promise<LoopbackOptionTicket>,specimen:Specimen='dispatch'){
  if(process.platform!=='darwin')throw Error('loopback-offline-browser-unsupported');
  const signal=AbortSignal.any([AbortSignal.timeout(18000),...(shutdown?[shutdown]:[])]);
  const bytes=await fetchOwned(signal,specimen);signal.throwIfAborted();
  const dir=await mkdtemp('/private/tmp/testops-loopback-');
  try{
    const home=join(dir,'home'),tmp=join(dir,'tmp'),wrapper=join(dir,'chrome');
    await mkdir(home,{mode:0o700});await mkdir(tmp,{mode:0o700});
    await writeFile(wrapper,"#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1) (allow default) (deny network* (local ip \"*:*\") (remote ip \"*:*\") )' '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \"$@\"\n",{flag:'wx',mode:0o700});
    const browser=await chromium.launch({executablePath:wrapper,timeout:8000,env:{HOME:home,TMPDIR:tmp,PATH:'/usr/bin:/bin'},args:['--disable-background-networking','--disable-component-update','--disable-sync']});
    const abort=()=>{void browser.close().catch(()=>{});};signal.addEventListener('abort',abort,{once:true});
    try{
      signal.throwIfAborted();
      const ctx=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false});
      let violations=0;await ctx.route('**/*',r=>{violations++;return r.abort();});await ctx.routeWebSocket('**/*',s=>{violations++;return s.close();});
      const page=await ctx.newPage();page.setDefaultTimeout(2500);
      ctx.on('page',p=>{violations++;void p.close().catch(()=>{});});page.on('download',d=>{violations++;void d.cancel().catch(()=>{});});
      const url='data:text/html;base64,'+bytes.toString('base64');await page.goto(url,{waitUntil:'load'});
      // 只在已经按字节核准的夹具中按标准控件和当前选项发现动作；调用方不能提供地址、选择器或选项值。
      const sessionId=randomUUID(),control=page.getByRole('combobox'),field=page.locator('input:not([type]),input[type="text"]');
      if(await control.count()!==1||await field.count()!==1||!await control.isVisible()||!await control.isEnabled())throw Error('loopback-control-mismatch');
      const labelOf=(el:unknown)=>{
        const node=el as {getAttribute:(k:string)=>string|null;labels?:ArrayLike<{textContent:string|null}>};
        return (node.getAttribute('aria-label')??Array.from(node.labels??[]).map(x=>x.textContent).join(' ')).trim();
      };
      const controlLabel=await control.evaluate(labelOf);
      const choices=await control.getByRole('option',{includeHidden:true}).allTextContents();
      if(!controlLabel||choices.length!==2||new Set(choices).size!==2||choices.some(x=>!x.trim()||x.length>64))throw Error('loopback-options-ambiguous');
      const optionLabel=choices[1]!;
      const snap=async()=>{
        signal.throwIfAborted();
        if(violations||page.url()!==url||await field.count()!==1||await control.count()!==1)throw Error('loopback-observation-boundary');
        const state={label:await field.evaluate(labelOf),isVisible:await field.isVisible(),required:await field.evaluate(el=>(el as unknown as {required:boolean}).required)};
        if(!state.label||state.label.length>64)throw Error('loopback-label-unavailable');
        return {...state,stateDigest:digest(JSON.stringify(state)),observationId:randomUUID()};
      };
      const first=await snap(),ticket:LoopbackOptionTicket={sessionId,targetId:'synthetic-loopback-'+specimen,observationId:first.observationId,stateId:first.stateDigest,controlId:randomUUID(),optionId:randomUUID()};
      if(choose){
        // 宿主不回复也必须在共同期限内结束，不能把目录和清理责任交给选择回调。
        const reply=await new Promise<LoopbackOptionTicket>((resolve,reject)=>{
          signal.throwIfAborted();
          const stop=()=>reject(Error('loopback-option-deadline'));
          signal.addEventListener('abort',stop,{once:true});
          Promise.resolve().then(()=>choose({ticket:{...ticket},controlLabel,optionLabel,fieldLabel:first.label,visible:first.isVisible,required:first.required},signal))
            .then(resolve,reject).finally(()=>signal.removeEventListener('abort',stop));
        });
        if(!reply||Object.keys(reply).length!==Object.keys(ticket).length||!(Object.keys(ticket) as (keyof LoopbackOptionTicket)[]).every(k=>reply[k]===ticket[k]))throw Error('loopback-option-not-approved');
      }
      const readChoice=()=>control.evaluate(el=>(el as unknown as {selectedIndex:number}).selectedIndex);
      if((await snap()).stateDigest!==first.stateDigest||await readChoice()!==0||await control.evaluate(labelOf)!==controlLabel||JSON.stringify(await control.getByRole('option',{includeHidden:true}).allTextContents())!==JSON.stringify(choices))throw Error('loopback-stale-state');
      await control.selectOption({label:optionLabel});const last=await snap();
      if(await readChoice()!==1)throw Error('loopback-selection-mismatch');
      if(violations||first.isVisible||first.required||!last.isVisible||!last.required)throw Error('loopback-transition-missing');
      const viewport=await page.evaluate(()=>{const w=globalThis as unknown as {innerWidth:number;innerHeight:number;devicePixelRatio:number};return {innerWidth:w.innerWidth,innerHeight:w.innerHeight,devicePixelRatio:w.devicePixelRatio};});
      const configured=page.viewportSize();
      if(!configured||viewport.innerWidth!==configured.width||viewport.innerHeight!==configured.height||!Number.isFinite(viewport.devicePixelRatio)||viewport.devicePixelRatio<=0)throw Error('loopback-viewport-mismatch');
      signal.throwIfAborted();
      return {sessionId,browserVersion:browser.version(),viewport,source:'owned-loopback-http-to-offline-chrome' as const,httpRequests:1 as const,browserNetworkRequests:0 as const,documentDigest:digest(bytes),documentBytes:bytes.length,observations:[first,last],transitions:[{from:first.observationId,to:last.observationId,fromState:first.stateDigest,toState:last.stateDigest,action:'选择'+optionLabel,controlLabel,optionLabel}],closed:true as const,executionAuthorized:false as const,formalPassed:0 as const};
    }finally{signal.removeEventListener('abort',abort);await browser.close();}
  }finally{await rm(dir,{recursive:true,force:true});}
}
