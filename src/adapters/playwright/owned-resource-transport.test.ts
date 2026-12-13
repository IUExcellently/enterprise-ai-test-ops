import {expect,it} from 'vitest';
import {probeOwnedResourceTransport} from './owned-resource-transport.js';
it('工具不接收调用者指定目标或资源',async()=>{
  await expect(Reflect.apply(probeOwnedResourceTransport,undefined,['unknown'])).rejects.toThrow('不接受');
});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('自有源的 HTML、CSS、脚本和 JSON 仅由中介分别获取并核验',async()=>{
  const x=await probeOwnedResourceTransport();expect(x.status).toBe('verified');
  if(x.status!=='verified')throw Error('missing');
  expect(x.mediatorRequests).toBe(4);expect(x.resources.map(r=>r.path)).toEqual(['/','/style.css','/app.js','/state.json']);
  expect(x.totalBytes).toBe(x.resources.reduce((s,r)=>s+r.size,0));
  expect(x.browserRequests).toBe(0);expect(x.productionHttp).toBe('blocked');
});
