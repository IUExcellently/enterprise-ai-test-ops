import {createHash} from 'node:crypto';
import {expect,it,vi} from 'vitest';
import type {Page} from 'playwright-core';
import {formalUiTestSample} from '../../core/ui-reference/__fixtures__/formal-ui-input.js';
import {reviewedFixtureBytes} from './reviewed-dispatch-assets.js';
import {observeOwnedPersonnelMetrics} from './formal-ui-metrics.js';

const sha=(v:Uint8Array)=>'sha256:'+createHash('sha256').update(v).digest('hex');
function build(){
  const {entry,plan}=formalUiTestSample(),bytes=reviewedFixtureBytes('normal','synthetic-personnel-search');
  plan.targetDigest=entry.trusted.targetDigest=sha(bytes);
  entry.planBytes=Buffer.from(JSON.stringify(plan));entry.trusted.planDigest=sha(entry.planBytes);
  const fake={url:()=> 'data:text/html;base64,'+bytes.toString('base64'),frames:()=>[1],context:()=>({browser:()=>({version:()=>'158.0.0.0'})}),
    evaluate:vi.fn(()=>Promise.resolve([{id:'width',stepId:'measure',actualId:'searchbox',metric:'width',actual:160,unit:'css-px'}]))};
  return {fake,entry,page:fake as unknown as Page};
}
it('测试替身只验证宿主交接、前后检查与不冒充正式结果',async()=>{
  const {fake,entry,page}=build(),scope=vi.fn();const r=await observeOwnedPersonnelMetrics(page,entry,scope);
  expect(scope).toHaveBeenCalledTimes(2);expect(fake.evaluate).toHaveBeenCalledOnce();
  expect(r).toMatchObject({formalGate:'not-run',nativeRunId:null,observed:[{metric:'width',unit:'css-px'}]});
});
it('无有效宿主检查、错文档、子框架及浏览器版本漂移均不读取页面',async()=>{
  for(const kind of ['no-scope','document','subframe','browser'] as const){
    const {fake,entry,page}=build();if(kind==='document')fake.url=()=>'about:blank';
    if(kind==='subframe')fake.frames=()=>[1,2];
    if(kind==='browser')fake.context=()=>({browser:()=>({version:()=>'158.1.0.0'})});
    await expect(observeOwnedPersonnelMetrics(page,entry,()=>{if(kind==='no-scope')throw Error('no-scope');})).rejects.toThrow();
    expect(fake.evaluate).not.toHaveBeenCalled();
  }
});

it('观测回传缺失、非数值或携带超范围字段时拒绝报告',async()=>{
  for(const mode of ['missing','nonfinite','attachment']){
    const {fake,entry,page}=build();
    fake.evaluate.mockResolvedValue(mode==='missing'?[]:[{id:'width',stepId:'measure',actualId:'searchbox',metric:'width',
      actual:mode==='nonfinite'?NaN:160,unit:'css-px',...(mode==='attachment'?{pageText:'合成额外观测'}:{})}]);
    await expect(observeOwnedPersonnelMetrics(page,entry,()=>{})).rejects.toThrow('formal-ui-metrics-boundary');
  }
});
