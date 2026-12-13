import {describe,expect,it,vi} from 'vitest';
import {createLinuxProtectedTaskHost,type LinuxHostRegistration} from './linux-protected-host.js';
const digest='sha256:'+'1'.repeat(64);
function config():LinuxHostRegistration{
 return {executable:'/usr/bin/example',executableDigest:digest,browserVersion:'120.0.0.0',privateTemp:'/nonexistent/synthetic-private',
   mountNamespace:'mnt:[101]',networkNamespace:'net:[102]',task:{task:'1'.repeat(32),plan:digest,permit:digest,policy:digest,target:'synthetic-personnel-search',timeoutMs:500},
   assertAdmission:vi.fn(),assertLiveIsolation:vi.fn()};
}
describe('专用 Linux 受信浏览器宿主',()=>{
 it('无有效登记摘要、预算及内核身份时不建立宿主',()=>{
  const r=config();
  for(const bad of [{executableDigest:'none'},{mountNamespace:'mnt'},{networkNamespace:'none'},{browserVersion:'latest'},
    {task:{...r.task,timeoutMs:0}}])expect(()=>createLinuxProtectedTaskHost({...r,...bad})).toThrow();
 });
 it('拒绝跨任务及未获实际平台准入，不调用浏览器，不能把失败任务重放',async()=>{
  const r=config(),host=createLinuxProtectedTaskHost(r),use=vi.fn();
  expect(()=>host.verifyTask({...r.task,permit:'sha256:'+'2'.repeat(64)})).toThrow();
  expect(()=>host.verifyTask(r.task)).toThrow();
  expect(()=>host.verifyTask(r.task)).toThrow();
  await expect(host.withBrowser(new AbortController().signal,use)).rejects.toThrow();
  expect(r.assertAdmission).not.toHaveBeenCalled();expect(use).not.toHaveBeenCalled();
 });
});
