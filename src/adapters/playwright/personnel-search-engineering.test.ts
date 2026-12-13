import {personnelEngineeringTemplate} from '../../core/project-explorer/personnel-engineering-plan.js';
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {chromium} from 'playwright-core';
import {it,expect} from 'vitest';
import {dispatchArgs,dispatchWrapper} from './reviewed-dispatch-executor.js';
import {personnelSearchFixtureBytes} from './personnel-search-fixture.js';
import {inspectPersonnelSearchFixture} from './personnel-search-engineering.js';

it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('独立 Chrome：查询、空结果、清空；对照正常、故障和恢复，不登记正式运行',async()=>{
  const bytes=Buffer.from(JSON.stringify(personnelEngineeringTemplate));
  const dir=await mkdtemp('/private/tmp/testops-personnel-engineering-');
  try{
    const wrapper=join(dir,'chrome'),home=join(dir,'home'),tmp=join(dir,'tmp');
    await mkdir(home,{mode:0o700});await mkdir(tmp,{mode:0o700});await writeFile(wrapper,dispatchWrapper,{flag:'wx',mode:0o700});
    const browser=await chromium.launch({executablePath:wrapper,args:[...dispatchArgs],timeout:8000,env:{HOME:home,TMPDIR:tmp,PATH:'/usr/bin:/bin'}});
    try{
      for(const mode of ['normal','fault','recovery'] as const){
        const context=await browser.newContext({offline:true,serviceWorkers:'block',acceptDownloads:false,viewport:{width:1280,height:720},deviceScaleFactor:1});
        try{
          let violations=0;
          await context.route('**/*',r=>{violations++;return r.abort();});
          await context.routeWebSocket('**/*',s=>{violations++;return s.close();});
          const page=await context.newPage();
          await expect(inspectPersonnelSearchFixture(page,mode,bytes)).rejects.toThrow('personnel-fixture-mismatch');
          await page.goto('data:text/html;base64,'+personnelSearchFixtureBytes(mode).toString('base64'),{timeout:4000});
          const report=await inspectPersonnelSearchFixture(page,mode,bytes);
          expect(report.observations.map(o=>o.actualCount)).toEqual(mode==='fault'?[3,3,3]:[1,0,3]);
          expect(report.observations.map(o=>o.passed)).toEqual(mode==='fault'?[false,false,true]:[true,true,true]);
          expect(report.passed).toBe(mode!=='fault');expect(report.executionAuthorized).toBe(false);expect(violations).toBe(0);
        }finally{await context.close();}
      }
    }finally{await browser.close();}
  }finally{await rm(dir,{recursive:true,force:true});}
},30000);
