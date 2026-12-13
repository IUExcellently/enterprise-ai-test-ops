import {expect,it} from 'vitest';
import {probeOwnedHttpBoundary} from './owned-http-boundary.js';

it('拒绝调用方指定目标',async()=>{
  await expect(Reflect.apply(probeOwnedHttpBoundary,null,['unused'])).rejects.toThrow('不接受目标或参数');
});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_OWNED_HTTP_PROBE!=='1')('真实客户端只连到本次批准端口；预算只交付一次，不能证明浏览器已隔离',async()=>{
  expect(await probeOwnedHttpBoundary()).toMatchObject({mediator:'verified',approved:{attempts:2,served:1},denied:{attempts:0,served:0},browserStarted:false,browserHttp:'blocked',executionAuthorized:false});
},12000);

it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_OWNED_CHROME_PROBE!=='1')('保留 Chrome 原生沙箱的独立实测，不满足时关闭而不重试',async()=>{
  const {probeOwnedChromeHttpBoundary}=await import('./owned-chrome-http-boundary.js');
  const result=await probeOwnedChromeHttpBoundary();
  console.info('owned-chrome-http',JSON.stringify(result));
  expect(result.executionAuthorized).toBe(false);
  expect(result.productionHttp).toBe('blocked');
  expect(result).toHaveProperty('deniedHits',0);
  if(result.status==='observed')expect(result.hits).toBe(1);
  else expect(result.status).toBe('blocked');
},18000);
