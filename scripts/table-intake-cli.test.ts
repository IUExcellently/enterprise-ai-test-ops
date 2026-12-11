import { cpSync, existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { runCli } from '../src/interfaces/cli/main.js';

const fixture = fileURLToPath(new URL('../examples/spreadsheet-market/', import.meta.url));
const ctx={name:'ai-testops',version:'1.0.0'};
let dir:string, file:string, map:string, out:string;
const run=(...args:string[])=>{
  let stdout='',stderr='';
  const code=runCli(args,ctx,{stdout:t=>{stdout+=t;},stderr:t=>{stderr+=t;}});
  return {code,stdout,stderr};
};
const importCases=(...rest:string[])=>run('import-cases',file,'--mapping',map,'--json',...rest);
beforeEach(()=>{
  dir=mkdtempSync(join(realpathSync(tmpdir()),'table-test-'));
  file=join(dir,'cases.csv'); map=join(dir,'mapping.json'); out=join(dir,'draft');
  cpSync(join(fixture,'cases.csv'),file); cpSync(join(fixture,'mapping.json'),map);
});
afterEach(()=>rmSync(dir,{recursive:true,force:true}));

it('CLI 预演只报告范围，应用保留原文并校验规范草案',()=>{
  const source=readFileSync(file), mapping=readFileSync(map);
  const preview=importCases();
  expect(preview.code).toBe(0);
  expect(preview.stdout).toContain('"includedRows":1');
  expect(preview.stdout).toContain('"excludedRows":1');
  expect(preview.stdout).toContain('"excludedSteps":1');
  expect(readdirSync(dir).sort()).toEqual(['cases.csv','mapping.json']);
  expect(importCases('--apply','--out',out).code).toBe(0);
  expect(run('validate',join(out,'assets'),'--json').code).toBe(0);
  expect(run('trace',join(out,'assets'),'--json').code).toBe(0);
  const manifest=readFileSync(join(out,'import-manifest.json'),'utf8');
  expect(manifest).toContain('发送消息');
  expect(manifest).toContain('收到答复');
  expect(manifest).toContain('out-of-scope');
  expect(manifest).toContain('"unassignedExpectedLines"');
  const assetDir=join(out,'assets','test-cases');
  const name=readdirSync(assetDir)[0]!;
  const asset=readFileSync(join(assetDir,name),'utf8');
  expect(asset).toContain('输入框显示北风助手');
  expect(asset).not.toContain('发送消息');
  expect(asset).not.toContain('收到答复');
  expect(asset).toContain('"status": "draft"');
  expect(asset).toContain('"status": "none"');
  expect(existsSync(join(out,'runs'))).toBe(false);
  expect(importCases('--apply','--out',out).code).not.toBe(0);
  expect(readFileSync(file)).toEqual(source);
  expect(readFileSync(map)).toEqual(mapping);
  expect(readFileSync(join(out,'import-manifest.json'),'utf8')).toBe(manifest);
});

it('歧义列名与未知审批字段拒绝，不打开输出目录',()=>{
  writeFileSync(file,readFileSync(file,'utf8').replace('标题,步骤','标题,标题,步骤'));
  expect(importCases('--out',out,'--apply').stdout).toContain('ambiguous-column');
  expect(existsSync(out)).toBe(false);
  writeFileSync(map,readFileSync(map,'utf8').replace('"version": 1','"version": 1, "approval": true'));
  expect(importCases().stdout).toContain('invalid-mapping');
});

it('不能把选中后步骤的预期错误地映射到超范围步骤',()=>{
  writeFileSync(map,readFileSync(map,'utf8').replace('"step": 2','"step": 3'));
  expect(importCases('--out',out,'--apply').code).not.toBe(0);
  expect(existsSync(out)).toBe(false);
});

it.skipIf(process.platform==='win32')('不通过符号链接读入',()=>{
  const alias=join(dir,'alias.csv');symlinkSync(file,alias);
  expect(run('import-cases',alias,'--mapping',map,'--json').code).not.toBe(0);
});
