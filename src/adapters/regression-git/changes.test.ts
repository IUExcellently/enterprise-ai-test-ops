import { execFileSync } from 'node:child_process';
import { mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect,it } from 'vitest';
import { readCommitChanges } from './changes.js';
import { recommendRegression, regressionDossier, safeRelative } from '../../core/assessment/change-impact.js';

it('实际 Git NUL 差异区分重命名、新建、删除及修改；未知变化保守标记',()=>{
  const root=mkdtempSync(join(tmpdir(),'testops-impact-'));
  const git=(...args:string[])=>execFileSync('git',args,{cwd:root,encoding:'utf8',env:{PATH:process.env.PATH,HOME:root,GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(root,'no-gitconfig'),GIT_ALLOW_PROTOCOL:'',LC_ALL:'C'}}).trim();
  const commit=(message:string)=>{git('add','--all');git('-c','user.name=Fixture','-c','user.email=fixture@example.invalid','-c','commit.gpgsign=false','commit','-qm',message);return git('rev-parse','HEAD');};
  try{
    git('init','-q');
    for(const file of ['表单.ts','policy.ts','removed.ts'])writeFileSync(join(root,file),file);
    const base=commit('initial');
    renameSync(join(root,'表单.ts'),join(root,'new name.ts'));rmSync(join(root,'removed.ts'));
    writeFileSync(join(root,'policy.ts'),'changed');writeFileSync(join(root,'unknown.ts'),'unmapped');
    const target=commit('changed'), diff=readCommitChanges(root,base,target);
    expect(diff.changes).toEqual(expect.arrayContaining([{status:'R',previous:'表单.ts',path:'new name.ts'},{status:'M',path:'policy.ts'},{status:'D',path:'removed.ts'},{status:'A',path:'unknown.ts'}]));
    const c=(caseId:string,direct:string[],dependencies:string[],critical=false)=>({caseId,direct,dependencies,critical});
    const input={version:1,base,target,cases:[c('tc-form',['表单.ts'],[]),c('tc-list',[],['policy.ts']),c('tc-critical',[],[],true),c('tc-other',[],[])]};
    const results=recommendRegression(diff,input);
    expect(results.recommendations.map(r=>r.priority)).toEqual(['required','recommended','required','manual-review']);
    expect(results.unknownPaths).toContain('unknown.ts');
    expect(results.executionAuthorized).toBe(false);
    expect(()=>readCommitChanges(root,'HEAD',target)).toThrow();
    expect(()=>recommendRegression(diff,{...input,base:target})).toThrow();
    expect(()=>recommendRegression(diff,{...input,cases:[input.cases[0],input.cases[0]]})).toThrow();
    expect(git('status','--porcelain')).toBe('');
  }finally {rmSync(root,{force:true,recursive:true});}
});
it('不接受越界、控制字符路径，不以不完整记录声称已修复',()=>{
  for(const path of ['.git/config','a/../b','/abc','a\\b','foo\nbar','a:b','a//b'])expect(safeRelative(path)).toBe(false);
  const scan={mode:'collection' as const,entries:[],files:0,issues:[]};
  expect(regressionDossier(scan,scan,'tc-example','desktop',{base:'1'.repeat(40),target:'2'.repeat(40),changes:[]})).toMatchObject({outcome:'inconclusive',closed:false});
});
