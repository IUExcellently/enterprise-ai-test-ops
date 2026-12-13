import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe,it,expect } from 'vitest';
import { runRegressionSource } from './regression-source.js';
import { analyzeRegressionSources } from '../../adapters/regression-git/source-graph.js';
import { readPinnedSourceBlob } from '../../adapters/regression-git/changes.js';
const base='14cd384ccbec404ad90cb0c44286b5abffd7a2f2',target='cbec4c5d3386d3890a771c12ee75068896b3c63b';
describe('源码依赖与待审回归',()=>{
  it('在源码读取前拒绝越界、无效版本和非代码文件',()=>{
    for(const path of ['../x.ts','.git/y.ts','data.json'])expect(()=>readPinnedSourceBlob('.',target,path,100)).toThrow('invalid-selection');
    expect(()=>analyzeRegressionSources('.',{base,target,changes:[]},{version:1,base,target:base,sources:[],cases:[]})).toThrow('invalid-source-impact');
  });
  it('调用参数不完整不派发',()=>{
    expect(runRegressionSource(['a','b','x','--run'],{stdout:()=>{},stderr:()=>{}})).toBe(2);
  });
  it.runIf(process.env.TESTOPS_LOCAL_GIT_IMPACT==='1')('真实 Git 对照经消费者解析静态声明，不执行目标源码',()=>{
    const dir=mkdtempSync(join(tmpdir(),'testops-sources-'));
    try{
      const files=['src/interfaces/cli/product-review.ts','src/core/generation/openapi-draft-import.ts','src/core/assets/parse.ts','src/interfaces/cli/review-bundle.ts'];
      const file=join(dir,'mapping.json');
      writeFileSync(file, JSON.stringify({version:1,base,target,sources:files,cases:[{caseId:'tc-source-engineering',entry:files[0],critical:false}]}));
      let out='';expect(runRegressionSource([base,target,file,'--json'],{stdout:s=>{out+=s;},stderr:s=>{throw new Error(s);}})).toBe(0);
      const r=JSON.parse(out) as ReturnType<typeof analyzeRegressionSources>;
      expect(r.edges).toContainEqual({from:files[0],to:files[1],basis:'static-esm-relative-candidate'});
      expect(r.edges).toContainEqual({from:files[1],to:files[2],basis:'static-esm-relative-candidate'});
      expect(r.tasks).toMatchObject([{caseId:'tc-source-engineering',priority:'required',review:'pending',dispatched:false}]);
      expect(r.unknownChangedPaths.length).toBeGreaterThan(0);
      expect(r).toMatchObject({completeCoverage:false,executionAuthorized:false,dispatchCount:0});
      process.stdout.write(`实际 Git 源码回读：${r.sources.length} 个 blob、${r.edges.length} 条依赖候选、${r.tasks.length} 项待审、${r.unknownChangedPaths.length} 条变更未关联。\n`);
    }finally{rmSync(dir,{recursive:true,force:true});}
  });
});
