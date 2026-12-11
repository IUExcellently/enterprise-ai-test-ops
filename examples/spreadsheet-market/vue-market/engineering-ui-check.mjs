// 合成参考的工程比较，不读取企业设计稿、账号或截图，不生成正式测试事实。
import {chromium,expect} from '@playwright/test';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const reference=await readFile(new URL('./ui-reference/reference.html',import.meta.url),'utf8');
const browser=await chromium.launch();
const proc=spawn(process.execPath,[fileURLToPath(new URL('./serve.mjs',import.meta.url)),'--mode','healthy','--port','0'],{stdio:['ignore','pipe','pipe']});
const closed=once(proc,'close');let diagnostic='';
proc.stderr.setEncoding('utf8').on('data',data=>{diagnostic+=data;});
let complete=false;
try{
 const raw=String((await once(proc.stdout,'data',{signal:AbortSignal.timeout(5000)}))[0]);
 const meta=/** @type {unknown} */(JSON.parse(raw));
 assert.ok(meta&&typeof meta==='object'&&'origin' in meta&&typeof meta.origin==='string');
 const origin=meta.origin;assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/u);
 for(const width of [1440,390]){
  for(const source of ['reference','app']){
   const ctx=await browser.newContext({viewport:{width,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
   try{
    let rejected=0;await ctx.route('**/*',async route=>{
     const req=route.request(),u=new URL(req.url());
     if(source==='app'&&req.method()==='GET'&&u.origin===origin&&(['/','/api/experts','/market'].includes(u.pathname)||/^\/assets\/[\w-]+\.(js|css)$/u.test(u.pathname))){await route.continue();return;}
     rejected++;await route.abort();
    });
    const page=await ctx.newPage();
    if(source==='reference')await page.setContent(reference);
    else{await page.goto(origin);await page.getByRole('button',{name:'打开示例目录'}).click();}
    const banner=page.getByTestId('market-banner');
    await expect(banner).toBeVisible();
    const pad=/** @type {unknown} */(await page.evaluate("getComputedStyle(document.querySelector('[data-testid=market-banner]')).paddingTop"));
    const rect=await banner.boundingBox();assert.ok(rect);
    assert.equal(pad,source==='reference'?'24px':'16px');assert.equal(rect.height,source==='reference'?72:56);
    await page.getByRole('button',{name:'查看北风助手详情'}).click();
    const dialog=page.getByRole('dialog',{name:'助手详情'});await expect(dialog).toBeVisible();await page.keyboard.press('Escape');
    if(source==='reference')await expect(dialog).toHaveCount(0);
    else{await expect(dialog).toBeVisible();await page.getByRole('button',{name:'关闭详情'}).click();await expect(dialog).toHaveCount(0);}
    assert.equal(rejected,0);console.log(JSON.stringify({source,width,bannerHeight:rect.height,paddingTop:pad,escapeCloses:source==='reference'}));
   }finally{await ctx.close();}
  }
 }
 complete=true;
}finally{proc.kill('SIGTERM');try{await closed;if(complete)assert.deepEqual(JSON.parse(diagnostic.trim()),{event:'closed',apiReads:2,denied:0});}finally{await browser.close();}}
