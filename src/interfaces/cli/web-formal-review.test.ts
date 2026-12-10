import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const bin=join(root,'bin/testops.js');
const example=join(root,'openspec/changes/archive/2026-12-10-add-web-plan-review/profile-example.json');

it('正式 Web 待审入口使用指定资产快照和真实内置文件，不接受执行或复用摘要',()=>{
  const temp=mkdtempSync(join(tmpdir(),'testops-formal-web-review-'));
  const assets=join(temp,'assets');
  try {
    cpSync(join(root,'src/core/assets/__fixtures__/valid'),assets,{recursive:true});
    symlinkSync(join(root,'node_modules'),join(assets,'node_modules'),process.platform==='win32'?'junction':'dir');
    const base=['web-formal-review',example,'--assets',assets,'--case','tc-login-001@1','--gate','gate-release@1',
      '--target','http://127.0.0.1:4173/profile','--viewport','375x900','--viewport','1280x900','--rounds','3',
      '--timeout-ms','90000','--operation','navigation','--operation','fill-synthetic','--operation','submit-synthetic','--evidence','failure-screenshot','--json'];
    const exec=(args:string[])=>spawnSync(process.execPath,[bin,...args],{cwd:temp,encoding:'utf8',timeout:8000});
    const r=exec(base);
    expect(r.status,r.stdout+r.stderr).toBe(0);
    const info=JSON.parse(r.stdout) as {executionDigest:string;review:{reviewDigest:string}};
    expect(info).toMatchObject({outcome:'review-only',authorization:'not-granted',executionAuthorized:false,
      executed:false,browserStarted:false,caseRef:{id:'tc-login-001',version:1},gateRef:{id:'gate-release',version:1},
      budget:{rounds:3,timeoutMs:90000}});
    expect(info.executionDigest).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(info.executionDigest).not.toBe('sha256:'+info.review.reviewDigest);
    const unauthorized=exec([...base,'--approved-sha256',info.executionDigest]);
    expect(unauthorized.status).toBe(2);
    const wrongCase=exec(base.map(v=>v==='tc-login-001@1'?'tc-login-001@99':v));
    expect(wrongCase.status,wrongCase.stdout).toBe(1);
    expect(wrongCase.stdout).toContain('not-granted');
    const wrongTarget=exec(base.map(v=>v==='http://127.0.0.1:4173/profile'?'https://example.invalid/':v));
    expect(wrongTarget.status).toBe(1);
    expect(readdirSync(temp)).toEqual(['assets']);
    expect(execFileSync(process.execPath,[bin,'web-formal-review','--help'],{encoding:'utf8'})).toContain('不授权');
  } finally {rmSync(temp,{recursive:true,force:true});}
},25000);
