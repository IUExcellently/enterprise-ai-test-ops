import {expect,it} from 'vitest';
import {runProjectExplore} from './project-explore.js';
import {ExitCode} from '../../shared/exit-codes.js';
const run=async(args:string[])=>{
  const out:string[]=[];
  const code=await runProjectExplore(['owned-resource-lab',...args],{stdout:s=>out.push(s),stderr:()=>{}});
  return {code,out};
};
it.each([[],['--save','--synthetic-only'],['--synthetic-only','other'],['--synthetic-only','']])('拒绝未选择合成模式或额外输入：%j',async(...args)=>{
  expect((await run(args)).code).toBe(ExitCode.Usage);
});
it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('命令输出分开中介实际网络回执及未执行的浏览器',async()=>{
  const {code,out}=await run(['--synthetic-only','--json']);expect(code).toBe(ExitCode.Success);
  expect(JSON.parse(out.join(''))).toMatchObject({authorization:'not-granted',formalBusinessExecution:false,data:{status:'verified',mediatorRequests:4,browserRequests:0,productionHttp:'blocked'}});
});
