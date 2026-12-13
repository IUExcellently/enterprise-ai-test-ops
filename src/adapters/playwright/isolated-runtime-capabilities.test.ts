import {expect,it} from 'vitest';
import {openOwnedIsolationAdapter,probeIsolatedRuntimeCapabilities} from './isolated-runtime-capabilities.js';

it('可选适配器拒绝自报目标、额外能力或关闭后的工作；不降级启用浏览器',async()=>{
  const session=openOwnedIsolationAdapter();
  expect(session.capabilities).toMatchObject({deployedWorker:false,untrustedTargetAuthorized:false,browserIsolation:'unverified'});
  await expect(session.run({version:1,kind:'owned-file-policy-check',budget:2,url:'unapproved'})).rejects.toThrow();
  await expect(session.run({version:1,kind:'external-browser',budget:2})).rejects.toThrow();
  session.close();await expect(session.run({version:1,kind:'owned-file-policy-check',budget:2})).rejects.toThrow();
});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_OWNED_FILE_POLICY_PROBE!=='1')('独立系统程序真实受限读取自己生成的文件，不将结果提升为强制浏览器隔离',async()=>{
  const session=openOwnedIsolationAdapter(),job={version:1,kind:'owned-file-policy-check',budget:2};
  const result=session.run(job);
  await expect(session.run(job)).rejects.toThrow();
  expect(await result).toMatchObject({status:'verified-owned-file-policy',allowedReads:1,deniedReads:1,browserIsolation:'unverified',formalExecution:false});
  session.close();
});
it('入口没有可由宿主传入的命令、网络目标或探针路径',async()=>{
  await expect(Reflect.apply(probeIsolatedRuntimeCapabilities,null,['unused'])).rejects.toThrow();
});
