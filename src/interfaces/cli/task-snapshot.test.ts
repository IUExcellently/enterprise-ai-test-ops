import { mkdtempSync,readFileSync,writeFileSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { it,expect } from 'vitest';

const bin=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const example=(k:string)=>readFileSync(new URL('../../../openspec/changes/add-ai-case-generation-and-traceability/'+k+'-example.json',import.meta.url));
it('从独立 CLI 进程恢复，不覆盖旧状态，也不信任篡改的检查点或漂移的原文',()=>{
  const cwd=mkdtempSync(join(tmpdir(),'testops-snapshot-'));
  const path=(s:string)=>join(cwd,s);
  const call=(op:string)=>spawnSync(process.execPath,[bin,'task-snapshot',op,'--json'],{cwd,encoding:'utf8'});
  try{
    for(const k of ['outline','plan','review'])writeFileSync(path(k+'.json'),example(k));
    const src='合成原文，不应输出';
    writeFileSync(path('requirements.md'),src);
    expect(call('prepare').status).toBe(1);
    writeFileSync(path('review.json'),JSON.stringify({...JSON.parse(example('review').toString()) as Record<string,unknown>,includeRequirements:true}));
    expect(call('prepare').status).toBe(0);
    const f=path('task-snapshot.json'),saved=readFileSync(f);
    expect(call('prepare').status).toBe(1);
    const resumed=call('resume');expect(resumed.status).toBe(0);
    expect(resumed.stdout).toContain('review-context-restored'); expect(resumed.stdout).not.toContain(src);
    writeFileSync(path('requirements.md'),src+'（修订）');expect(call('resume').stdout).toContain('snapshot-mismatch');
    writeFileSync(path('requirements.md'),src); writeFileSync(f,saved.toString().replace('awaiting-human-review','approved'));
    const altered=call('resume');expect(altered.status).toBe(1);expect(altered.stdout).toContain('snapshot-mismatch');
  }finally{rmSync(cwd,{recursive:true,force:true});}
},30000);
