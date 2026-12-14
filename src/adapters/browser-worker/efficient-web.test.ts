import type {Page} from 'playwright-core';
import {expect,it} from 'vitest';
import {compileEfficientWeb} from '../../core/generation/efficient-web.js';
import {runEfficientWeb} from './efficient-web.js';

const target={by:'testid',name:'field'};
const oracle={source:'PRD',ref:'AC1',digest:'sha256:'+'1'.repeat(64)};
const input={version:1,caseId:'case1',steps:[
  {op:'navigate',path:'/list'},
  {op:'fill',target,value:'item'},
  {op:'blur',target},
  {op:'hover',target},
  {op:'click',target},
  {op:'select',target,value:'A'},
  {op:'expect-visible',target,expected:true,...oracle},
  {op:'expect-response',path:'/items',expected:200,...oracle,ref:'AC2'},
  {op:'expect-text',target,expected:'Ready',...oracle,ref:'AC3'},
]};
function fake(){
  const actions:string[]=[];
  const frame={},ctx={pages:()=>[page],on(){},off(){}};
  const element={waitFor(){},count:()=>1,isVisible:()=>true,innerText:()=>'Ready',
    click:()=>actions.push('click'),blur:()=>actions.push('blur'),hover:()=>actions.push('hover'),
    fill:(v:string)=>actions.push(v),selectOption:({label}:{label:string})=>actions.push(label)};
  const page={context:()=>ctx,frames:()=>[frame],mainFrame:()=>frame,isClosed:()=>false,
    getByTestId:()=>element,on(){},off(){}} as unknown as Page;
  const bridge={navigate:(path:string)=>{actions.push(path);return Promise.resolve();},responseStatus:()=>Promise.resolve(200)};
  return {page,element,actions,bridge};
}
it('无桥或绑定漂移时不开始操作',async()=>{
  const {page,actions,bridge}=fake();
  const {planDigest}=compileEfficientWeb(input);
  const signal=AbortSignal.timeout(5000);
  await expect(runEfficientWeb(page,input,planDigest,signal,()=>{})).rejects.toThrow();
  await expect(runEfficientWeb(page,input,planDigest+'x',signal,()=>{},bridge)).rejects.toThrow();
  expect(actions).toEqual([]);
});
it('九步执行不调用模型，明确失败保留以往断言',async()=>{
  const {planDigest}=compileEfficientWeb(input);
  for(const status of [200,503]){
    const {page,actions,bridge}=fake();
    bridge.responseStatus=()=>Promise.resolve(status);
    const result=await runEfficientWeb(page,input,planDigest,AbortSignal.timeout(5000),()=>{},bridge);
    expect(actions).toEqual(['/list','item','blur','hover','click','A']);
    expect(result).toMatchObject({status:status===200?'Passed':'Failed',modelCalls:0,formalReady:false,
      observed:status===200?[true,true,true]:[true,false],remaining:status===200?0:1});
  }
});
it('定位歧义或边界变化时停止，未判定不作为失败',async()=>{
  const {page,actions,bridge,element}=fake();
  const {planDigest}=compileEfficientWeb(input);
  element.count=()=>2;
  expect(await runEfficientWeb(page,input,planDigest,AbortSignal.timeout(5000),()=>{},bridge))
    .toMatchObject({status:'Unknown',completed:1,observed:[],remaining:8});
  expect(actions).toEqual(['/list']);
});

it('宿主取消时不继续执行或重试悬挂的桥操作',async()=>{
  const {page,actions,bridge}=fake();
  const stop=new AbortController();
  const {planDigest}=compileEfficientWeb(input);
  bridge.navigate=()=>{stop.abort();return new Promise<void>(()=>{});};
  expect(await runEfficientWeb(page,input,planDigest,stop.signal,()=>{},bridge))
    .toMatchObject({status:'Unknown',completed:0,remaining:9});
  expect(actions).toEqual([]);
});
