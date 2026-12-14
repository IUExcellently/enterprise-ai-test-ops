import {describe,it,expect} from 'vitest';
import {runSyntheticWriteWorkflow} from './synthetic-write-workflow.js';

it('合成草稿不允许传入任意目标',async()=>{
  await expect(runSyntheticWriteWorkflow('unknown' as never)).rejects.toThrow('合成模式无效');
});
describe.skipIf(process.env.TESTOPS_SYNTHETIC_WRITE!=='1')('独占回环草稿写后读',()=>{
  for(const mode of ['normal','fault','recovery'] as const){
    it(mode,async()=>{
      const report=await runSyntheticWriteWorkflow(mode);
      expect(report.requests).toBe(10);
      expect(report.formalRunId).toBeNull();
      const outcome=mode==='fault'?'Failed':'Passed';
      expect(report.status).toBe(outcome);
      const valid={create:'Passed',readCreated:'Passed',update:'Passed',readUpdated:'Passed'};
      const rejected={create:'Passed',readCreated:'Not Run',update:'Not Run',readUpdated:'Not Run'};
      expect(report.results).toEqual([
        {dataset:'minimum',status:outcome,steps:{...valid,readUpdated:outcome}},
        {dataset:'below',status:'Passed',steps:rejected},
        {dataset:'maximum',status:'Passed',steps:valid},
        {dataset:'above',status:'Passed',steps:rejected},
      ]);
    });
  }
});
