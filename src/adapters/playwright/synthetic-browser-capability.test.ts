import {afterEach,expect,it,vi} from 'vitest';
import * as executor from './reviewed-dispatch-executor.js';
import {inspectSyntheticBrowserCapability} from './synthetic-browser-capability.js';

afterEach(()=>{vi.restoreAllMocks();});
it('组件未能读取时仍阻断直连且不回显路径或错误文本',async()=>{
  const mock=vi.spyOn(executor,'inspectReviewedDispatchExecutor').mockRejectedValue(Error('/home/private-person/component'));
  const result=await inspectSyntheticBrowserCapability();
  expect(result).toMatchObject({componentInventory:{status:process.platform==='darwin'?'unavailable':'unsupported-platform'},
    directHttp:{status:'blocked'},browserStarted:false,networkRequests:0,executionAuthorized:false});
  expect(mock).toHaveBeenCalledTimes(process.platform==='darwin'?1:0);
  expect(JSON.stringify(result)).not.toContain('private-person');
});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('在 Mac 上读取固定合成运行组件但不启动浏览器',async()=>{
  const result=await inspectSyntheticBrowserCapability();
  expect(result).toMatchObject({componentInventory:{status:'bytes-read'},
    directHttp:{status:'blocked'},independentRuntimeAccount:'not-verified',productionIsolation:'not-verified',
    browserStarted:false,networkRequests:0,executionAuthorized:false});
  expect(result.componentInventory.status==='bytes-read'&&result.componentInventory.executorDigest).toMatch(/^sha256:[0-9a-f]{64}$/u);
  expect(JSON.stringify(result)).not.toMatch(/\/Users\/|\/Applications\//u);
},30000);
