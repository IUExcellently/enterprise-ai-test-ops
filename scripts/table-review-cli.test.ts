import { existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { expect,it } from 'vitest';
import { runCli } from '../src/interfaces/cli/main.js';

it('原表、草案、候选脚本只读摘要；未审核或摘要漂移在加载配置前阻断',async()=>{
  const root=mkdtempSync(join(realpathSync(tmpdir()),'table-review-cli-'));
  const run=async(args:string[])=>{
    let out='',err='';
    const code=await runCli(args,{name:'ai-testops',version:'0.0.0'},{stdout:s=>{out+=s;},stderr:s=>{err+=s;}});
    return {code,out,err};
  };
  try{
    const source=join(root,'cases.csv'),mapping=join(root,'mapping.json'),draft=join(root,'draft');
    writeFileSync(source,'标题,操作,预期\n选择对象,点击选择,名称正确\n');
    writeFileSync(mapping,JSON.stringify({version:1,sourceId:'demo',sheet:'CSV',headerRow:1,
      columns:{title:'标题',steps:'操作',expected:'预期'},scope:{description:'只选择',stopCondition:'显示名称',
        excludedActions:['发送'],rows:[{row:2,expectedByStep:[{step:1,line:1}]}]}}));
    expect((await run(['import-cases',source,'--mapping',mapping,'--out',draft,'--apply'])).code).toBe(0);
    const assets=join(draft,'assets'), caseFile=join(assets,'test-cases',readdirSync(join(assets,'test-cases'))[0]!);
    const manifest=join(draft,'import-manifest.json'), config=join(root,'playwright.config.mjs'), script=join(root,'main.spec.mjs');
    const untouched=join(root,'config-loaded');
    writeFileSync(config,"import {writeFileSync} from 'node:fs'; writeFileSync("+JSON.stringify(untouched)+",'不应执行');");
    writeFileSync(script,'// 独立候选内容，不执行');
    const tc=JSON.parse(readFileSync(caseFile,'utf8')) as {id:string;automation:unknown;review:unknown;links?:unknown};
    tc.automation={status:'automated',entry:'main.spec.mjs'};
    writeFileSync(caseFile,JSON.stringify(tc));
    const reviewArgs=['table-review',manifest,'--source',source,'--case-file',caseFile,'--config',config,'--json'];
    const proposed=await run(reviewArgs);
    expect(proposed.code).toBe(0);
    expect(proposed.out).toContain('table-step-1-line-1');
    expect(proposed.out).toContain('not-granted');
    expect(existsSync(untouched)).toBe(false);
    const runs=join(root,'runs');mkdirSync(runs);
    const execute=['run',assets,'--playwright-config',config,'--base-url','http://127.0.0.1:9','--case',tc.id,
      '--project','phone','--gate','gate-sample','--purpose','formal','--timeout','90','--runs-dir',runs,'--table-manifest',manifest,'--json'];
    expect((await run(execute)).out).toContain('未加载 Playwright 配置');
    expect(existsSync(untouched)).toBe(false);
    const approve={status:'approved',approval:{by:{type:'human',id:'synthetic-review-fixture'},at:'2026-12-11T00:00:00Z',scope:'single'}};
    tc.review=approve;tc.links=(JSON.parse(proposed.out) as {reviewLinks:unknown}).reviewLinks;
    writeFileSync(caseFile,JSON.stringify(tc));
    writeFileSync(join(assets,'gate-sample.json'),JSON.stringify({schemaVersion:1,kind:'QualityGatePolicy',id:'gate-sample',version:1,
      title:'合成门禁',rules:[{id:'no-failed',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}],
      origin:{method:'manual',createdBy:{type:'program',id:'synthetic-fixture'},createdAt:'2026-12-11T00:00:00Z'},review:approve}));
    writeFileSync(script,'// 内容变了');
    expect((await run(execute)).out).toContain('未加载 Playwright 配置');
    expect(existsSync(untouched)).toBe(false);
    expect(readdirSync(runs)).toEqual([]);
    writeFileSync(source,'标题,操作,预期\n选择对象,点击选择,原件已改\n');
    expect((await run(reviewArgs)).code).toBe(1);
  }finally{rmSync(root,{recursive:true,force:true});}
});
