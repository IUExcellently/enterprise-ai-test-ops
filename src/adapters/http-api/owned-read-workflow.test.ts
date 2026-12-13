import {describe,expect,it} from 'vitest';
import {runOwnedReadWorkflow} from './owned-read-workflow.js';
describe('受限多步合成 GET 工程入口',()=>{
  it('不接受任意地址或已取消任务',async()=>{
    await expect(runOwnedReadWorkflow('invalid' as 'rooms','normal')).rejects.toThrow();
    await expect(runOwnedReadWorkflow('rooms','normal',AbortSignal.abort())).rejects.toThrow();
  });
  describe.skipIf(process.env.TESTOPS_OWNED_GRAPH_SMOKE!=='1')('本轮独立回环服务实测',()=>{
    for(const catalog of ['workorders','rooms'] as const)for(const mode of ['normal','fault','recovery'] as const){
      it(catalog+' '+mode,async()=>{
        const r=await runOwnedReadWorkflow(catalog,mode);
        expect(r.results.map(x=>x.status)).toEqual(mode==='fault'?['Passed','Failed','Blocked','Passed']:Array(4).fill('Passed'));
        expect(r.actualRequests).toBe(mode==='fault'?3:4);expect(r.requests).toBe(r.actualRequests);
        expect(r.serviceClosed).toBe(true);expect(r.responseBodyBytes).toBeGreaterThan(0);expect(r.formalRunId).toBeNull();
      });
    }
  });
});
