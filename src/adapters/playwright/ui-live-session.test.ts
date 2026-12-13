import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import type {Page} from 'playwright-core';
import {formalUiTestSample} from '../../core/ui-reference/__fixtures__/formal-ui-input.js';
import {reviewedFixtureBytes} from './reviewed-dispatch-assets.js';
import {observeLiveUiSession} from './ui-live-session.js';

function setup(event?:'navigation'|'popup'|'disconnect'){
  const {entry,plan}=formalUiTestSample(),bytes=reviewedFixtureBytes('normal','synthetic-personnel-search');
  const sha=(v:Buffer)=>'sha256:'+createHash('sha256').update(v).digest('hex');
  plan.targetDigest=entry.trusted.targetDigest=sha(bytes);entry.planBytes=Buffer.from(JSON.stringify(plan));entry.trusted.planDigest=sha(Buffer.from(entry.planBytes));
  const frame={},browser={isConnected:()=>event!=='disconnect',version:()=>'158.0.0.0'};
  const ctx=Object.assign(new EventEmitter(),{browser:()=>browser,pages:():unknown[]=>[page]});
  const page=Object.assign(new EventEmitter(),{context:()=>ctx,mainFrame:()=>frame,frames:()=>[frame],isClosed:()=>false,
    url:()=>'data:text/html;base64,'+bytes.toString('base64'),evaluate:vi.fn(()=>{
      if(event==='navigation')page.emit('framenavigated',frame);if(event==='popup')ctx.emit('page',{});
      return Promise.resolve([{id:'width',stepId:'measure',actualId:'searchbox',metric:'width',actual:160,unit:'css-px'}]);
    })});
  return {page,ctx,read:()=>observeLiveUiSession(page as unknown as Page,new AbortController().signal,()=>{},entry)};
}
it('同一活动页面借用结束后释放监听；替身不构成实测',async()=>{
  const s=setup();expect((await s.read()).observed[0]?.actual).toBe(160);expect(s.page.eventNames()).toEqual([]);expect(s.ctx.eventNames()).toEqual([]);
});
it.each(['navigation','popup','disconnect'] as const)('%s 后拒绝结果且不重启工作器',async event=>{
  const s=setup(event);await expect(s.read()).rejects.toThrow('formal-ui-live-session-drift');
  expect(s.page.evaluate).toHaveBeenCalledTimes(event==='disconnect'?0:1);expect(s.ctx.eventNames()).toEqual([]);
});
