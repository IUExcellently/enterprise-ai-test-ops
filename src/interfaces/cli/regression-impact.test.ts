import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { recommendRegression } from '../../core/assessment/change-impact.js';
import { expect,it } from 'vitest';
import { runRegressionImpact } from './regression-impact.js';

it('命令拒绝不完整的运行目录组合',()=>{
  expect(runRegressionImpact(['a','b','c','--before','sample'],{stdout:()=>{},stderr:()=>{}})).toBe(2);
});
it.runIf(process.env.TESTOPS_LOCAL_GIT_IMPACT==='1')('对当前项目两个实际提交进行只读命令回读，不启动业务',()=>{
  const base=execFileSync('git',['rev-parse','HEAD^'],{encoding:'utf8'}).trim();
  const target=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const root=mkdtempSync(join(tmpdir(),'testops-impact-map-'));
  try{
    const mapping=join(root,'map.json');writeFileSync(mapping,JSON.stringify({version:1,base,target,cases:[{caseId:'tc-impact-engineering',direct:['src/interfaces/service/formal-ui-native.ts'],dependencies:[],critical:false}]}));
    let out='';const code=runRegressionImpact([base,target,mapping,'--json'],{stdout:s=>{out+=s;},stderr:()=>{}});
    expect(code).toBe(0);
    const r=JSON.parse(out) as ReturnType<typeof recommendRegression>;
    expect(r.base).toBe(base);expect(r.target).toBe(target);expect(r.executionAuthorized).toBe(false);expect(r.changes.length).toBeGreaterThan(0);
    process.stdout.write(`只读 Git：${base.slice(0,7)}→${target.slice(0,7)}；变更 ${r.changes.length}，映射结果 ${r.recommendations[0]?.priority}，未映射 ${r.unknownPaths.length}。\n`);
  }finally{rmSync(root,{recursive:true,force:true});}
});
