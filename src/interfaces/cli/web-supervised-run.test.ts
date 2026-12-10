import { spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath,pathToFileURL } from 'node:url';
import { expect,it } from 'vitest';

const root=fileURLToPath(new URL('../../../',import.meta.url));

it('正式 Web 监督入口拒绝缺少审批、错误夹具和伪造回执，不占用轮次或生成运行',()=>{
  const tmp=realpathSync(mkdtempSync(join(tmpdir(),'testops-supervised-web-')));
  try {
    const assets=join(tmp,'assets'),runsDir=join(tmp,'runs'),ledger=join(tmp,'ledger');
    mkdirSync(runsDir);mkdirSync(ledger,{mode:0o700});
    cpSync(join(root,'src/core/assets/__fixtures__/valid'),assets,{recursive:true});
    symlinkSync(join(root,'node_modules'),join(assets,'node_modules'),process.platform==='win32'?'junction':'dir');
    const input={file:join(root,'openspec/changes/archive/2026-12-10-add-web-plan-review/profile-example.json'),
      assets,runsDir,target:'http://127.0.0.1:4173/profile',caseArg:'tc-login-001@1',gateArg:'gate-release@1',
      viewports:['375x900','1280x900'],rounds:3,timeoutMs:30000,operations:['navigation','fill-synthetic','submit-synthetic']};
    const module=pathToFileURL(join(root,'dist/interfaces/cli/run.js')).href;
    const script=`import {runSupervisedWeb} from ${JSON.stringify(module)};
const input=${JSON.stringify(input)};
const base={approvalBytes:Buffer.from('{}'),round:1,ledgerDir:${JSON.stringify(ledger)},fixtureDigest:'sha256:'+'1'.repeat(64)};
const results=[];
for (const grant of [null,{...base,ownsExactListener:()=>false},{...base,ownsExactListener:()=>true}]) {
  const seen=[];
  const r=await runSupervisedWeb(input,{acquire:async b=>{seen.push(b.executionDigest);return grant;}});
  results.push({ok:r.ok,exists:!!r.run,seen,issues:r.issues});
}
console.log(JSON.stringify(results));`;
    const raw=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8',cwd:tmp,timeout:10000});
    expect(raw.status,raw.stdout+raw.stderr).toBe(0);
    const reports=JSON.parse(raw.stdout) as {ok:boolean;exists:boolean;seen:string[];issues:unknown[]}[];
    expect(reports).toHaveLength(3);
    for(const row of reports) {
      expect(row.seen).toHaveLength(1);
      expect(row.seen[0]).toMatch(/^sha256:[a-f0-9]{64}$/);
      expect(row).toMatchObject({ok:false,exists:false});
      expect(row.issues).toHaveLength(1);
    }
    expect(readdirSync(runsDir)).toEqual([]);
    expect(readdirSync(ledger)).toEqual([]);
  } finally {rmSync(tmp,{recursive:true,force:true});}
},25000);
