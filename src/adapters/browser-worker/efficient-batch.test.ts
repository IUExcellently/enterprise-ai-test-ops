import {expect,it} from 'vitest';
import type {Page} from 'playwright-core';
import {compileSemanticBatch,runSemanticBatch} from './efficient-batch.js';
import {prepareProtectedSemantic} from './protected-semantic.js';
const input={catalog:{id:'demo',tabs:['A','B'],field:'mode',options:['X','Y']},
  steps:[{kind:'tab',from:'A',to:'B'},{kind:'option',from:'X',to:'Y'}],
  expectations:[{source:'PRD',ref:'AC1',expected:'B'},{source:'UED',ref:'UI2',expected:'Y'}]};
const {batchDigest}=compileSemanticBatch(input);
it('来源、冲突、漏项、状态断链或额外能力均拒绝',()=>{
  for(const row of [{source:'source'},{expected:'A'},{ref:'/*'},{allow:true}]){
    expect(()=>compileSemanticBatch({...input,expectations:[{...input.expectations[0],...row},input.expectations[1]]})).toThrow();
  }
  expect(()=>compileSemanticBatch({...input,expectations:[]})).toThrow();
  expect(()=>compileSemanticBatch({...input,steps:[input.steps[0],input.steps[0]],expectations:[input.expectations[0],input.expectations[0]]})).toThrow();
  expect(compileSemanticBatch(input)).toMatchObject({executionAuthorized:false,evidenceAuthorized:false,script:expect.stringContaining('runSemanticBatch(') as unknown});
});
it('即使仅改动预期引用也必须重新审核',async()=>{
  await expect(runSemanticBatch({} as Page,{...input,expectations:[{...input.expectations[0],ref:'AC3'},input.expectations[1]]},
    batchDigest,new AbortController().signal,()=>{})).rejects.toThrow();
});
it.each(['normal','mismatch','unknown'])('批量操作，异常不自行修复：%s',async mode=>{
  const spec=prepareProtectedSemantic(Buffer.from(JSON.stringify(input.catalog)),Buffer.from(JSON.stringify(input.steps)));
  let active='A',choice='X',actions=0;
  const frame={},ctx={pages:()=>[page],on:()=>{},off:()=>{}};
  const page={context:()=>ctx,mainFrame:()=>frame,url:()=>spec.url,isClosed:()=>false,frames:()=>[frame],on:()=>{},off:()=>{},
    getByRole:(_:string,{name}:{name:string})=>({count:()=>mode==='unknown'?2:1,getAttribute:()=>String(active===name),
      click:()=>{actions++;if(mode==='normal')active=name;},inputValue:()=>choice,selectOption:({label}:{label:string})=>{actions++;choice=label;}})} as unknown as Page;
  const result=await runSemanticBatch(page,input,batchDigest,new AbortController().signal,()=>{});
  expect(result).toMatchObject({status:mode==='normal'?'Passed':mode==='mismatch'?'Failed':'Unknown',nativeRun:null,modelCalls:0});
  expect(actions).toBe(mode==='normal'?2:mode==='mismatch'?1:0);
});
