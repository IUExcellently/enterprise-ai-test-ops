import { createRequire } from 'node:module';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { makeDeclarativeWebTemplates } from './declarative-web-templates.js';
import { isWebFailurePng, isWebObservation } from '../../core/run/web-evidence-policy.js';
import { parseReporterEvents } from '../../core/run/events.js';

const require=createRequire(import.meta.url);
const pathOf=(name:string)=>require.resolve(name);
const children=(dir:string):string[]=>existsSync(dir)?readdirSync(dir).flatMap(n=>{
  const path=join(dir,n);return lstatSync(path).isDirectory()?children(path):[path];
}):[];
const mode=process.env['TESTOPS_WEB_SOURCE_PROBE']==='1'?it:it.skip;
const runnerDir=dirname(fileURLToPath(import.meta.url));

/** 只在显式工程验证时使用真实 Chromium。未使用业务目标、端口、运行目录或历史附件。 */
mode('真实独立工程故障：旧 fixture 即使关闭拷贝提示仍落盘；可信 Core 工作者只生成白名单文件',()=>{
  const root=mkdtempSync(join(tmpdir(),'testops-web-source-probe-'));
  try{
    const control=join(root,'control'), strict=join(root,'strict'), runtime=join(root,'runtime');
    for(const dir of [control,strict,runtime]) mkdirSync(dir,{mode:0o700});
    const env:NodeJS.ProcessEnv={};
    for(const k of ['HOME','PATH','USERPROFILE','LOCALAPPDATA','SystemRoot','WINDIR','PLAYWRIGHT_BROWSERS_PATH'])
      if(process.env[k])env[k]=process.env[k];
    Object.assign(env,{TMPDIR:runtime,TMP:runtime,TEMP:runtime});
    // 旧链路的独立正对照；不读取任何历史页面。默认 fixture 自己产生附件。
    const out=join(control,'output'), controlMeta=join(control,'control-meta.json');
    writeFileSync(join(control,'reporter.cjs'),"const fs=require('node:fs');module.exports=class {onTestEnd(t,r){fs.writeFileSync("+JSON.stringify(controlMeta)+",JSON.stringify({status:r.status,names:r.attachments.map(a=>a.name)}));}};");
    writeFileSync(join(control,'playwright.config.cjs'),'module.exports='+JSON.stringify({testDir:'.',testMatch:'probe.spec.cjs',
      workers:1,retries:0,outputDir:out,reporter:[[join(control,'reporter.cjs')]],use:{screenshot:'off',trace:'off',video:'off',offline:true}}));
    writeFileSync(join(control,'probe.spec.cjs'),"const {test,expect}=require("+JSON.stringify(pathOf('@playwright/test'))+");test('工程故障',async({page})=>{await page.route('**/*',r=>r.abort());await page.setContent('<title>synthetic</title><p>fixture only</p>');expect(await page.locator('p').textContent()).toBe('deliberate mismatch');});");
    const old=spawnSync(process.execPath,[pathOf('@playwright/test/cli'),'test','-c',join(control,'playwright.config.cjs')],{cwd:control,env:{...env,PLAYWRIGHT_NO_COPY_PROMPT:'1'},timeout:35000});
    expect(old.status).toBe(1);expect(JSON.parse(readFileSync(controlMeta,'utf8'))).toEqual({status:'failed',names:['error-context']});
    expect(children(out).some(f=>f.endsWith('error-context.md'))).toBe(true);
    // 使用真实浏览器及生产模板，仅替换获准页面观察入口为完全离线工程对照。
    const observer=join(strict,'declarative-web.js');
    writeFileSync(join(strict,'package.json'),'{"type":"module"}');
    writeFileSync(observer,`export async function observeDeclarativeWebViewport(browser,{viewport,onFailure}){
      const c=await browser.newContext({viewport,offline:true,javaScriptEnabled:false,serviceWorkers:'block'});
      try{const p=await c.newPage();await p.route('**/*',r=>r.abort());await p.setContent('<title>synthetic</title><p>engineering only</p>');
        const seen=await p.locator('p').textContent();if(seen!=='engineering only')throw Error('bad probe');
        await onFailure(p);return {viewport,outcome:'failed',steps:[{index:1,op:'expect-text',status:'failed',observed:'unexpected'}],evidenceCaptured:true};
      }finally{await c.close();}
    }`);
    writeFileSync(join(strict,'approved-web-plan.json'),'{}');
    const wrapper=makeDeclarativeWebTemplates({adapterPath:observer,playwrightPath:pathOf('playwright-core'),caseId:'tc-probe',
      target:'http://127.0.0.1:4173/probe',planSha256:'0'.repeat(64),timeoutMs:15000,viewports:[{id:'web-375x900',width:375,height:900}]}).wrapper;
    const spec=join(strict,'declarative-web.spec.mjs'),events=join(strict,'events.jsonl'),art=join(strict,'output');
    writeFileSync(spec,wrapper);
    const fixed=spawnSync(process.execPath,[spec,'--execute'],{cwd:strict,env:{...env,TESTOPS_REPORTER_OUTPUT:events,TESTOPS_WEB_ARTIFACT_ROOT:art},timeout:35000});
    expect(fixed.status).toBe(1);expect(fixed.stderr.toString()).toBe('');
    const flow=parseReporterEvents(readFileSync(events,'utf8'));
    expect(flow.rejected).toBe(0);const end=flow.events.find(e=>e.type==='testEnd');
    expect(end?.result.status).toBe('failed');expect(flow.events.at(-1)).toMatchObject({type:'end',status:'failed'});
    expect(end?.result.attachments.map(a=>a.name)).toEqual(['approved-web-failure','declarative-web-observations']);
    expect(children(art).map(p=>relative(art,p).split(/[\\/]/).join('/')).sort()).toEqual([
      'web-375x900/approved-web-failure.png','web-375x900/declarative-web-observations.json']);
    const png=readFileSync(join(art,'web-375x900','approved-web-failure.png'));
    expect(isWebFailurePng(png,{id:'web-375x900',width:375,height:900})).toBe(true);
    const receipt=readFileSync(join(art,'web-375x900','declarative-web-observations.json'));
    expect(isWebObservation(receipt,{id:'web-375x900',width:375,height:900},'0'.repeat(64),['expect-text'],true)).toBe(true);
    expect(children(strict).some(f=>f.endsWith('error-context.md'))).toBe(false);
    expect(children(runtime).some(f=>/error-context\.md|\.webm|trace\.zip/.test(f))).toBe(false);
  } finally{rmSync(root,{recursive:true,force:true});}
},85_000);

it('正式工作器不导入 Playwright Test 自动 fixture，不使用用户 reporter，不把错误/控制台原文写入协议',()=>{
  const x=makeDeclarativeWebTemplates({adapterPath:join(runnerDir,'declarative-web.js'),playwrightPath:pathOf('playwright-core'),
    caseId:'tc-check',target:'http://127.0.0.1:4173/probe',planSha256:'0'.repeat(64),timeoutMs:10000,viewports:[{id:'web-375x900',width:375,height:900}]}).wrapper;
  expect(x).not.toContain(pathToFileURL(pathOf('@playwright/test')).href);
  expect(x).not.toMatch(/testInfo|\.attach\(|ariaSnapshot\(|\.tracing\.|recordVideo:/);
  expect(x).toContain("stdout:'',stderr:''");
});
