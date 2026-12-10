// @ts-check
// 只在新的私有临时目录输出候选，不接受目标路径、不更新基线、不创建任何审核记录。
import { chromium } from '@playwright/test';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { demoOrigin, environmentFor, hash, key, openFixture, profiles, restrictDemo, revision } from './context.mjs';
const url=demoOrigin(process.argv[2]); const out=mkdtempSync(join(tmpdir(),'testops-pixel-candidates-'));
const browser=await chromium.launch();
try {
  for (const p of profiles) {
    const context=await browser.newContext({viewport:p.viewport,deviceScaleFactor:1,colorScheme:'light',reducedMotion:'reduce',serviceWorkers:'block'});
    try {
      const page=await context.newPage();await restrictDemo(page,url);await openFixture(page,url);
      const data=await page.getByRole('button',{name:'保存设置'}).screenshot({animations:'disabled',caret:'hide',scale:'css'});
      writeFileSync(join(out,p.name+'.png'),data,{flag:'wx',mode:0o600});
      writeFileSync(join(out,p.name+'.json'),JSON.stringify({schemaVersion:1,kind:'VisualBaseline',provenance:'candidate',key,revision,digest:hash(data),environment:await environmentFor(page,browser,p.name)},null,2)+'\n',{flag:'wx',mode:0o600});
    } finally { await context.close(); }
  }
  console.log(JSON.stringify({status:'candidates-only',directory:out}));
} finally { await browser.close(); }
