import {describe,expect,it} from 'vitest';
import {runSyntheticApiWorkflow} from './synthetic-data-workflow.js';
describe('固定合成 API 多步骤和边界数据工程验证',()=>{
  it('运行前拒绝未识别目录与非法数据',async()=>{
    await expect(runSyntheticApiWorkflow('warehouse','normal',[{id:'unexpected/input',quantity:1}])).rejects.toThrow();
    await expect(runSyntheticApiWorkflow('course','normal',[{id:'a',quantity:1},{id:'a',quantity:0}])).rejects.toThrow();
  });
  describe.skipIf(process.env.TESTOPS_OWNED_API_DATASET_SMOKE!=='1')('独立回环 HTTP',()=>{
    for(const catalog of ['course','warehouse'] as const) for(const mode of ['normal','fault','recovery'] as const){
      it(catalog+' '+mode,async()=>{
        const min=catalog==='course'?0:1,max=catalog==='course'?3:5;
        const rows=[{id:'below',quantity:min-1},{id:'min',quantity:min},{id:'max',quantity:max},{id:'above',quantity:max+1}];
        const result=await runSyntheticApiWorkflow(catalog,mode,rows);
        expect(result.status).toBe(mode==='fault'?'Failed':'Passed');
        expect(result.requests).toBe(6);
        expect(result.results.map(x=>x.detail)).toEqual(['Not Run',mode==='fault'?'Failed':'Passed',mode==='fault'?'Failed':'Passed','Not Run']);
        expect(result.formalRunId).toBeNull();
      });
    }
  });
});
