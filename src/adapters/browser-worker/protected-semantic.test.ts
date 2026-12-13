import {expect,it} from 'vitest';
import type {Page} from 'playwright-core';
import {prepareProtectedSemantic,runProtectedSemantic} from './protected-semantic.js';
const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v));
it('两个不同业务登记均由相同语义角色解析并核验选择状态',async()=>{
 for(const names of [['首页','会议','时段','上午','下午'],['概览','课程','方式','远程','到场']]){
  const [a,b,field,x,y]=names as [string,string,string,string,string];
  const c=bytes({id:b,field,tabs:[a,b],options:[x,y]}),p=bytes([{kind:'tab',from:a,to:b},{kind:'option',from:x,to:y}]);
  const spec=prepareProtectedSemantic(c,p);let tab=a,option=x;const frame={};
  const ctx={pages:()=>[page],on:()=>{},off:()=>{}};
  const page={context:()=>ctx,mainFrame:()=>frame,url:()=>spec.url,isClosed:()=>false,frames:()=>[frame],on:()=>{},off:()=>{},
   getByRole:(role:string,s:{name:string})=>({count:()=>1,getAttribute:()=>String(tab===s.name),click:()=>{tab=s.name;},
    inputValue:()=>option,selectOption:(o:{label:string})=>{if(role==='combobox'&&s.name===field)option=o.label;}})} as unknown as Page;
  expect(await runProtectedSemantic(page,c,p,spec,new AbortController().signal,()=>{})).toMatchObject({observed:[true,true],formalReady:false,nativeRun:null});
  await expect(runProtectedSemantic(page,c,p,spec,new AbortController().signal,()=>{})).rejects.toThrow();
 }
});
it('拒绝外部地址、注入标签、未登记选项及额外操作字段',()=>{
 const c={id:'orders',tabs:['a','b'],options:['x','y'],field:'choice'};
 const step={kind:'tab',from:'a',to:'b'};
 for(const [cat,plan] of [[{...c,url:'https://example.invalid'},[step]],[{...c,field:'<input>'},[step]],[c,[{...step,to:'else'}]],[c,[{...step,selector:'*'}]]])
  expect(()=>prepareProtectedSemantic(bytes(cat),bytes(plan))).toThrow();
});
