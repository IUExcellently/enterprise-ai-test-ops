import {describe,it,expect} from 'vitest';
import {runProtectedBrowserTask,type ProtectedTaskHost} from './protected-browser-task.js';
import type {FormalUiInputs} from '../../core/ui-reference/formal-preflight.js';
const digest='sha256:'+'0'.repeat(64);
const task={task:'a'.repeat(32),target:'synthetic-personnel-search',permit:digest,plan:digest,policy:digest,timeoutMs:500};
const unavailable={} as FormalUiInputs;
const host:ProtectedTaskHost={verifyTask(){throw Error('未绑定受信任务');},verifyBoundary(){throw Error('未核实隔离');},withBrowser(){throw Error('不应打开浏览器');}};
describe('受保护浏览器任务处理器的准入顺序',()=>{
  it('拒绝带网址或额外字段的帧，不触及宿主',async()=>{
    await expect(runProtectedBrowserTask(host,{...task,target:'https://invalid.test'},unavailable,new AbortController().signal)).rejects.toThrow('protected-browser-task-rejected');
    const extra={...task,url:'about:blank'};
    await expect(runProtectedBrowserTask(host,extra,unavailable,new AbortController().signal)).rejects.toThrow('protected-browser-task-rejected');
  });
  it('拒绝错长任务票据、超时及未经宿主绑定的任务',async()=>{
    await expect(runProtectedBrowserTask(host,{...task,timeoutMs:30001},unavailable,new AbortController().signal)).rejects.toThrow('protected-browser-task-rejected');
    await expect(runProtectedBrowserTask(host,{...task,task:'1'},unavailable,new AbortController().signal)).rejects.toThrow('protected-browser-task-rejected');
    await expect(runProtectedBrowserTask(host,task,unavailable,new AbortController().signal)).rejects.toThrow('未绑定受信任务');
  });
  it('已取消任务不触及宿主',async()=>{
    await expect(runProtectedBrowserTask(host,task,unavailable,AbortSignal.abort(Error('取消')))).rejects.toThrow('取消');
  });
});

import {createHash} from 'node:crypto';
import type {Browser} from 'playwright-core';
import {formalUiTestSample} from '../../core/ui-reference/__fixtures__/formal-ui-input.js';
import {reviewedFixtureBytes} from '../playwright/reviewed-dispatch-assets.js';
const pin=(bytes:Buffer)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
function specimen(){
  const {entry,plan}=formalUiTestSample();
  const targetDigest=pin(reviewedFixtureBytes('normal','synthetic-personnel-search'));
  entry.planBytes=Buffer.from(JSON.stringify({...plan,targetDigest}));
  Object.assign(entry.trusted,{targetDigest,planDigest:pin(entry.planBytes)});
  return {input:entry,frame:{...task,plan:entry.trusted.planDigest,policy:entry.trusted.evidencePolicyDigest}};
}
it('已签设计不能替代实际宿主边界，拒绝时不建 Context',async()=>{
  const {input,frame}=specimen();
  const calls:string[]=[];
  const browser={} as Browser;
  const adapter:ProtectedTaskHost={verifyTask(){calls.push('task');},withBrowser(_s,use){calls.push('lease');return use(browser);},
    verifyBoundary(b){expect(b).toBe(browser);calls.push('boundary');throw Error('隔离待验');}};
  await expect(runProtectedBrowserTask(adapter,frame,input,new AbortController().signal)).rejects.toThrow('隔离待验');
  expect(calls).toEqual(['task','lease','boundary']);
});
it('空白 Page 不能创建时释放已建立的 Context，不采任何指标',async()=>{
  const {input,frame}=specimen();
  const calls:string[]=[];
  const ctx={async route(){},async routeWebSocket(){},newPage(){calls.push('page');return Promise.reject(Error('页面不可用'));},close(){calls.push('closed');return Promise.resolve();}};
  const browser={version:()=>'158.0.0.0',isConnected:()=>true,contexts:()=>[],newContext(){calls.push('context');return Promise.resolve(ctx);}} as unknown as Browser;
  const adapter:ProtectedTaskHost={verifyTask(){},withBrowser(_s,use){return use(browser);},verifyBoundary(){}};
  await expect(runProtectedBrowserTask(adapter,frame,input,new AbortController().signal)).rejects.toThrow('页面不可用');
  expect(calls).toEqual(['context','page','closed']);
});

import {createProtectedWorkerSession} from './protected-worker-session.js';
import {createWorkerSession} from './index.js';
function control(hello:{protocol:string;session:string;challenge:string},action:string,fields:object={}){
  return Buffer.from(JSON.stringify({protocol:hello.protocol,session:hello.session,challenge:hello.challenge,action,...fields}));
}
it('诊断端继续阻断合法提交；受信端拒绝不同策略、跨会话及重复提交',async()=>{
  const {input,frame}=specimen(),diag=createWorkerSession();
  expect(diag.exchange(control(diag.hello,'submit',frame)).state).toBe('blocked');
  const session=createProtectedWorkerSession(host,frame,input);
  await expect(session.exchange(control(diag.hello,'submit',frame))).rejects.toThrow('挑战');
  await expect(session.exchange(control(session.hello,'submit',{...frame,timeoutMs:1}))).rejects.toThrow('登记不一致');
  await expect(session.exchange(control(session.hello,'submit',frame))).rejects.toThrow('不可重放');
});
it('宿主冻结原件后仅允许一个在途提交，取消后不返回采集结果',async()=>{
  const {input,frame}=specimen();
  let opened=0;
  const adapter:ProtectedTaskHost={verifyTask(){},verifyBoundary(){},withBrowser(signal){opened++;return new Promise((_resolve,reject)=>{
    signal.addEventListener('abort',()=>reject(Error('任务取消')),{once:true});
  });}};
  const s=createProtectedWorkerSession(adapter,frame,input);
  input.planBytes.fill(0);
  const running=s.exchange(control(s.hello,'submit',frame));
  expect(opened).toBe(1);expect((await s.exchange(control(s.hello,'status'))).state).toBe('running');
  await expect(s.exchange(control(s.hello,'submit',frame))).rejects.toThrow('不可重放');
  expect((await s.exchange(control(s.hello,'cancel'))).state).toBe('cancelled');
  await expect(running).rejects.toThrow('任务取消');expect(opened).toBe(1);
});
