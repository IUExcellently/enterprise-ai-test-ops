import {EventEmitter} from 'node:events';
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
  {op:'select',target,value:'A'},
  {op:'expect-visible',target,expected:true,...oracle},
  {op:'click',target},
  {op:'expect-response',path:'/items',expected:200,...oracle,ref:'AC2'},
  {op:'expect-text',target,expected:'Ready',...oracle,ref:'AC3'},
]};
function fake(){
  const actions:string[]=[];
  const frame={},ctx={pages:()=>[page],on(){},off(){}};
  const element={waitFor(){},count:()=>1,isVisible:()=>true,innerText:()=>'Ready',
    click:()=>actions.push('click'),blur:()=>actions.push('blur'),hover:()=>actions.push('hover'),
    fill:(v:string)=>actions.push(v),selectOption:({label}:{label:string})=>actions.push(label)};
  const events=new EventEmitter();
  const emit=(status:number)=>{
    const request={url:()=>'https://example.invalid/items',method:()=>'GET',frame:()=>frame,
      redirectedFrom:()=>null,resourceType:()=>'fetch',postData:()=>null};
    events.emit('request',request);
    events.emit('response',{url:request.url,request:()=>request,status:()=>status,fromServiceWorker:()=>false});
    return status;
  };
  const page={context:()=>ctx,frames:()=>[frame],mainFrame:()=>frame,isClosed:()=>false,
    getByTestId:()=>element,url:()=>'https://example.invalid/list',on:events.on.bind(events),off:events.off.bind(events)} as unknown as Page;
  const bridge={navigate:(path:string)=>{actions.push(path);return Promise.resolve();},responseStatus:()=>Promise.resolve(200)};
  return {page,element,actions,bridge,emit,events};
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
    const {page,actions,bridge,emit,element}=fake();
    element.click=()=>{emit(status);return actions.push('click');};
    bridge.responseStatus=()=>Promise.resolve(status);
    const result=await runEfficientWeb(page,input,planDigest,AbortSignal.timeout(5000),()=>{},bridge);
    expect(actions).toEqual(['/list','item','blur','hover','A','click']);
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

it('勾选、取消和限定 Escape 逐步执行，断言保留布尔值',async()=>{
  const {page,element,actions}=fake();
  let checked=false;
  Object.assign(element,{
    check(){actions.push('check');checked=true;},
    uncheck(){actions.push('uncheck');checked=false;},
    isChecked:()=>checked,
    press(key:string){actions.push(key);},
  });
  const plan={...input,steps:[{op:'check',target},{op:'expect-checked',target,expected:true,...oracle},
    {op:'uncheck',target},{op:'press',target,key:'Escape'},{op:'expect-checked',target,expected:false,...oracle,ref:'AC2'}]};
  expect(await runEfficientWeb(page,plan,compileEfficientWeb(plan).planDigest,AbortSignal.timeout(5000),()=>{}))
    .toMatchObject({status:'Passed',observed:[true,true],completed:5});
  expect(actions).toEqual(['check','uncheck','Escape']);
});

it('早于点击的同路径请求、重复请求、缺失请求和桥失真均停止，且回收监听器',async()=>{
  for(const scenario of ['early','duplicate','missing','mismatch']){
    const {page,bridge,emit,events,element,actions}=fake();
    let calls=0;
    if(scenario==='early')bridge.navigate=()=>{emit(200);return Promise.resolve();};
    element.click=()=>{
      if(scenario==='duplicate')emit(200);
      if(scenario!=='missing')emit(scenario==='mismatch'?503:200);
      return actions.push('click');
    };
    bridge.responseStatus=()=>{calls++;return Promise.resolve(200);};
    const result=await runEfficientWeb(page,input,compileEfficientWeb(input).planDigest,AbortSignal.timeout(500),()=>{},bridge);
    expect(result).toMatchObject({status:'Unknown',observed:scenario==='early'?[]:[true]});
    if(scenario==='early')expect(actions).toEqual([]);
    expect(calls).toBe(scenario==='mismatch'?1:0);
    expect(events.eventNames()).toEqual([]);
  }
});

it('异步展开与启用只重复读取，不重放点击',async()=>{
  const {page,element,actions}=fake();
  let expanded=0,enabled=0;
  Object.assign(element,{
    getAttribute:(key:string)=>key==='aria-expanded'?String(++expanded>1):null,
    isEnabled:()=>++enabled>1,
  });
  const plan={...input,steps:[{op:'click',target},{op:'expect-expanded',target,expected:true,...oracle},
    {op:'expect-enabled',target,expected:true,...oracle,ref:'AC2'}]};
  expect(await runEfficientWeb(page,plan,compileEfficientWeb(plan).planDigest,AbortSignal.timeout(5000),()=>{}))
    .toMatchObject({status:'Passed',completed:3,observed:[true,true],modelCalls:0});
  expect(actions).toEqual(['click']);
  expect([expanded,enabled]).toEqual([2,2]);
});

it('未声明及无效的展开状态不是已收起，停止后续操作',async()=>{
  for(const value of [null,'mixed','false']){
    const {page,element,actions}=fake();
    Object.assign(element,{getAttribute:()=>value,isEnabled:()=>false});
    const plan={...input,steps:[{op:'expect-expanded',target,expected:false,...oracle},
      {op:'click',target},{op:'expect-enabled',target,expected:false,...oracle,ref:'AC2'}]};
    const result=await runEfficientWeb(page,plan,compileEfficientWeb(plan).planDigest,AbortSignal.timeout(5000),()=>{});
    expect(result).toMatchObject(value==='false'?{status:'Passed',observed:[true,true]}:{status:'Unknown',completed:0,observed:[]});
    expect(actions).toEqual(value==='false'?['click']:[]);
  }
});
