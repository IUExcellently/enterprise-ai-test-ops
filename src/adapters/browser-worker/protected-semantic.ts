import {createHash} from 'node:crypto';
import type {Page} from 'playwright-core';

const deny=():never=>{throw Error('protected-semantic-rejected');};
const digest=(bytes:Uint8Array)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const text=(s:unknown):s is string=>typeof s==='string'&&/^[\p{L}\p{N} _-]{1,32}$/u.test(s)&&s.trim()===s;
type Catalog={id:string;tabs:[string,string];field:string;options:[string,string]};
type Step={kind:'tab'|'option';from:string;to:string};
const exact=(o:unknown,k:string):o is Record<string,unknown>=>!!o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).sort().join(',')===k;
function decode(b:Uint8Array){
 if(!(b instanceof Uint8Array)||b.length<2||b.length>4096)return deny();
 const s=new TextDecoder('utf-8',{fatal:true}).decode(b);
 const obj:unknown=JSON.parse(s);
 // 原件必须为规范 JSON；拒绝重复字段及非规范编码。
 if(JSON.stringify(obj)!==s)return deny();return obj;
}
/** 不接受 HTML、JS、选择器或 URL；页面只由有界标签和本包固定只改 DOM 的模板生成。 */
export function prepareProtectedSemantic(catalogBytes:Uint8Array,planBytes:Uint8Array){
 const c=decode(catalogBytes),p=decode(planBytes);
 const pair=(v:unknown)=>Array.isArray(v)&&v.length===2&&v.every(text)&&v[0]!==v[1];
 if(!exact(c,'field,id,options,tabs')||!text(c.id)||!text(c.field)||!pair(c.tabs)||!pair(c.options)||
    !Array.isArray(p)||!p.length||p.length>6)return deny();
 const catalog=c as unknown as Catalog;
 const steps:Step[]=p.map((s:unknown)=>{
  if(!exact(s,'from,kind,to')||(s.kind!=='tab'&&s.kind!=='option')||!text(s.from)||!text(s.to)||s.from===s.to)return deny();
  const domain=s.kind==='tab'?catalog.tabs:catalog.options;
  if(!domain.includes(s.from)||!domain.includes(s.to))return deny();
  return {kind:s.kind,from:s.from,to:s.to};
 });
 const html='<!doctype html><html lang="zh"><meta charset="utf-8"><title>'+catalog.id+'</title><div role="tablist">'+
  catalog.tabs.map((name,i)=>'<button type="button" role="tab" aria-selected="'+String(i===0)+'">'+name+'</button>').join('')+
  '</div><select aria-label="'+catalog.field+'">'+catalog.options.map(x=>'<option>'+x+'</option>').join('')+'</select>'+
  '<script>for(const b of document.querySelectorAll("[role=tab]"))b.onclick=()=>{for(const t of document.querySelectorAll("[role=tab]"))t.setAttribute("aria-selected",String(t===b))}</script></html>';
 const url='data:text/html;base64,'+Buffer.from(html).toString('base64');
 return {catalog,steps,url,catalogDigest:digest(catalogBytes),planDigest:digest(planBytes)};
}
/** 同一已准入页面执行登记的语义状态转换。宿主负责取得页面、隔离、一次性许可与取消时关闭上下文。 */
export async function runProtectedSemantic(page:Page,catalogBytes:Uint8Array,planBytes:Uint8Array,
 pins:Readonly<{catalogDigest:string;planDigest:string}>,signal:AbortSignal,verifyBoundary:(p:Page)=>void){
 const c=prepareProtectedSemantic(catalogBytes,planBytes);
 if(c.catalogDigest!==pins.catalogDigest||c.planDigest!==pins.planDigest)return deny();
 const stop=AbortSignal.any([signal,AbortSignal.timeout(5000)]),ctx=page.context(),frame=page.mainFrame();
 let drift=false;const invalidate=()=>{drift=true;};
 const guard=()=>{stop.throwIfAborted();verifyBoundary(page);if(drift||page.isClosed()||page.url()!==c.url||
  ctx.pages().length!==1||ctx.pages()[0]!==page||page.frames().length!==1||page.mainFrame()!==frame)return deny();};
 page.on('framenavigated',invalidate);page.on('frameattached',invalidate);ctx.on('page',invalidate);
 const observed:boolean[]=[];
 try{guard();
  for(const s of c.steps){
   guard();
   if(s.kind==='tab'){
    const prev=page.getByRole('tab',{name:s.from,exact:true}),next=page.getByRole('tab',{name:s.to,exact:true});
    if(await prev.count()!==1||await next.count()!==1||await prev.getAttribute('aria-selected',{timeout:1000})!=='true'||
      await next.getAttribute('aria-selected',{timeout:1000})!=='false')return deny();
    guard();await next.click({timeout:1000});guard();
    observed.push(await next.getAttribute('aria-selected',{timeout:1000})==='true'&&await prev.getAttribute('aria-selected',{timeout:1000})==='false');
   }else{
    const field=page.getByRole('combobox',{name:c.catalog.field,exact:true});
    if(await field.count()!==1||await field.inputValue({timeout:1000})!==s.from)return deny();
    guard();await field.selectOption({label:s.to},{timeout:1000});guard();
    observed.push(await field.inputValue({timeout:1000})===s.to);
   }
   guard();if(!observed.at(-1))break;
  }
  return {observed,status:observed.every(Boolean)?'Passed' as const:'Failed' as const,formalReady:false as const,nativeRun:null,evidenceCount:0 as const};
 }finally{page.off('framenavigated',invalidate);page.off('frameattached',invalidate);ctx.off('page',invalidate);}
}
