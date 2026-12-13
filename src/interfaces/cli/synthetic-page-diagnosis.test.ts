import {afterEach,expect,it,vi} from 'vitest';
import {runProjectExplore} from './project-explore.js';

afterEach(()=>vi.unstubAllEnvs());
it('本机 Chrome 阶段诊断默认不启动，且拒绝未知目标和材料',async()=>{
  vi.stubEnv('TESTOPS_SYNTHETIC_PAGE_DIAGNOSIS',undefined);
  let stdout='';
  const io={stdout:(s:string)=>{stdout+=s;},stderr:()=>{}};
  const op='synthetic-page-diagnosis';
  expect(await runProjectExplore([op,'--synthetic-only','--json'],io)).toBe(0);
  expect(JSON.parse(stdout)).toMatchObject({kind:op,authorization:'not-granted',formalBusinessExecution:false,data:{status:'not-run'}});
  stdout='';
  expect(await runProjectExplore([op,'outside-target','--synthetic-only'],io)).not.toBe(0);
  expect(await runProjectExplore([op,'--json'],io)).not.toBe(0);
  expect(stdout).toBe('');
});
