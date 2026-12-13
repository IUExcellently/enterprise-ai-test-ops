import {it,expect,vi} from 'vitest';
import {formalUiTestSample} from '../../core/ui-reference/__fixtures__/formal-ui-input.js';
import {observeProtectedUiBeforeFormal} from './formal-ui-protected-bridge.js';
import type {LinuxHostRegistration} from '../../adapters/browser-worker/linux-protected-host.js';
function setup(){
 const {entry}=formalUiTestSample();
 const registration:LinuxHostRegistration={task:{task:'1'.repeat(32),plan:entry.trusted.planDigest,policy:entry.trusted.evidencePolicyDigest,
   permit:'sha256:'+'1'.repeat(64),target:'synthetic-personnel-search',timeoutMs:50},browserVersion:'158.0.0.0',
   executable:'/nonexistent/owned-chromium',executableDigest:'sha256:'+'a'.repeat(64),privateTemp:'/nonexistent/owned-profile',
   networkNamespace:'net:[101]',mountNamespace:'mnt:[102]',assertAdmission:vi.fn(),assertLiveIsolation:vi.fn()};
 return {registration,entry};
}
it('拒绝已取消、不同浏览器版本和未绑定的数值计划；不触及宿主或消费许可',async()=>{
 const {registration,entry}=setup(),s=new AbortController().signal;
 await expect(observeProtectedUiBeforeFormal(registration,entry,AbortSignal.abort(Error('已取消')))).rejects.toThrow('已取消');
 await expect(observeProtectedUiBeforeFormal({...registration,browserVersion:'101.0.0.0'},entry,s)).rejects.toThrow('protected-ui-bridge-denied');
 await expect(observeProtectedUiBeforeFormal({...registration,task:{...registration.task,policy:'sha256:'+'b'.repeat(64)}},entry,s)).rejects.toThrow('protected-ui-bridge-denied');
 expect(registration.assertAdmission).not.toHaveBeenCalled();
});
it('无合格来宾时不建页、不产生数值，也不会将工程观察当作正式证据',async()=>{
 const {registration,entry}=setup();
 await expect(observeProtectedUiBeforeFormal(registration,entry,new AbortController().signal)).rejects.toThrow();
 expect(registration.assertLiveIsolation).not.toHaveBeenCalled();
});
