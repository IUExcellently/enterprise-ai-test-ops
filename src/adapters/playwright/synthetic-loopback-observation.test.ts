import {expect,it} from 'vitest';
import {runSyntheticLoopbackObservation} from './synthetic-loopback-observation.js';
it('任意目标不是可用参数，不建立连接',async()=>{
  await expect(runSyntheticLoopbackObservation('https://example.invalid' as unknown as AbortSignal)).rejects.toThrow();
});
it('中断时不启动资源',async()=>{
  await expect(runSyntheticLoopbackObservation(AbortSignal.abort())).rejects.toThrow();
});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('真实回环一次且离线浏览器记录受控字段变化',async()=>{
  const r=await runSyntheticLoopbackObservation();
  expect(r).toMatchObject({httpRequests:1,browserNetworkRequests:0,closed:true,executionAuthorized:false,formalPassed:0});
  expect(r.browserVersion).toMatch(/^\d+[.]/);
  expect(r.viewport).toEqual({innerWidth:1280,innerHeight:720,devicePixelRatio:1});
  expect(r.documentDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
  expect(r.documentBytes).toBeLessThan(4096);
  expect(r.observations.map(o=>[o.label,o.isVisible,o.required])).toEqual([['配送地点',false,false],['配送地点',true,true]]);
  expect(r.transitions[0]).toMatchObject({fromState:r.observations[0]?.stateDigest,toState:r.observations[1]?.stateDigest});
  expect(r.observations[0]?.stateDigest).not.toBe(r.observations[1]?.stateDigest);
},22000);

it('拒绝未入包的夹具，不接受自定义位置或数据',async()=>{
  await expect(runSyntheticLoopbackObservation(undefined,undefined,'unknown' as 'workshop')).rejects.toThrow();
});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('独立业务文案和结构也从页面发现原生选项',async()=>{
  const r=await runSyntheticLoopbackObservation(undefined,p=>{
    expect(p).toMatchObject({controlLabel:'参加方式',fieldLabel:'座位号',optionLabel:'到场',ticket:{targetId:'synthetic-loopback-workshop'}});
    return Promise.resolve(p.ticket);
  },'workshop');
  expect(r.transitions[0]).toMatchObject({controlLabel:'参加方式',optionLabel:'到场'});
  expect(r.observations.map(x=>[x.isVisible,x.required])).toEqual([[false,false],[true,true]]);
},22000);

it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('宿主不给出决定，中止仍能释放浏览器和独立会话',async()=>{
  const cancel=new AbortController();
  const run=runSyntheticLoopbackObservation(cancel.signal,()=>{
    cancel.abort();
    return new Promise<never>(()=>{});
  });
  await expect(run).rejects.toThrow('loopback-option-deadline');
},22000);
