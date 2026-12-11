// 独立工程自检；不运行正式场景，也不采集页面或网络内容。
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';

async function service(){
  const child=spawn(process.execPath,[fileURLToPath(new URL('./serve.mjs',import.meta.url)),'--port','0','--mode','healthy'],{stdio:['ignore','pipe','pipe']});
  const closed=once(child,'close');let diagnostic='';
  child.stderr.setEncoding('utf8').on('data',s=>{diagnostic+=s;});
  try{
    const line=/** @type {unknown} */((await once(child.stdout,'data',{signal:AbortSignal.timeout(8000)}))[0]);
    const record=/** @type {unknown} */(JSON.parse(String(line)));
    assert.ok(record && typeof record==='object' && 'origin' in record && typeof record.origin==='string');const origin=record.origin;
    assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/u);
    return {origin,close:async()=>{child.kill('SIGTERM');const code=/** @type {unknown} */((await closed)[0]);assert.equal(code,0);const stats=/** @type {unknown} */(JSON.parse(diagnostic.trim()));assert.ok(stats && typeof stats==='object' && 'denied' in stats && 'apiReads' in stats);return {denied:stats.denied,apiReads:stats.apiReads};}};
  }catch(error){child.kill();throw error;}
}
const browser=await chromium.launch();const app=await service();
try{
  for(const viewport of [{width:1440,height:900},{width:390,height:844}]){
    const context=await browser.newContext({viewport,deviceScaleFactor:1,serviceWorkers:'block'});
    try{
      let blocked=0;
      await context.route('**/*',async route=>{
        const u=new URL(route.request().url());
        if(u.origin===app.origin&&route.request().method()==='GET'&&(/^\/assets\/[\w-]+\.(js|css)$/u.test(u.pathname)||['/','/api/experts','/market'].includes(u.pathname)))await route.continue();
        else{blocked++;await route.abort();}
      });
      const page=await context.newPage();await page.goto(app.origin);
      assert.deepEqual(await page.evaluate('({width:innerWidth,height:innerHeight})'),viewport);
      const button=(/** @type {string} */name)=>page.getByRole('button',{name,exact:true});
      await button('打开示例目录').click();await expect(button('选中北风助手')).toBeVisible();
      await button('下一页').click();await expect(button('选中西风助手')).toBeVisible();await button('上一页').click();
      await button('已收藏').click();await expect(button('选中东风助手')).toBeVisible();await button('目录').click();
      await page.getByLabel('领域').selectOption('技术');await expect(button('选中南风助手')).toBeVisible();await page.getByLabel('领域').selectOption('全部');
      const search=page.getByRole('searchbox');await search.pressSequentially('x'.repeat(51));await expect(search).toHaveValue('x'.repeat(50));await expect(page.getByText('未找到匹配的助手')).toBeVisible();await search.fill('');
      await button('查看北风助手详情').click();await expect(page.getByRole('dialog')).toBeVisible();await button('关闭详情').click();
      await button('选中北风助手').click();await expect(page.getByRole('textbox',{name:'输入框'})).toHaveValue('北风助手');assert.equal(blocked,0);
    }finally{await context.close();}
  }
  // 独立负向替身模拟意外快捷键；不向产品添加发送能力。
  const ctx=await browser.newContext({serviceWorkers:'block'});
  try{
    const page=await ctx.newPage();
    let attempts=0;
    await ctx.route('**/*',async route=>{
      const req=route.request();const u=new URL(req.url());
      if(u.origin===app.origin&&u.pathname==='/send'&&req.method()==='POST'){attempts++;await route.abort();return;}
      if(u.origin===app.origin&&req.method()==='GET'&&(u.pathname==='/'||/^\/assets\/[\w-]+\.(js|css)$/u.test(u.pathname)))await route.continue();
      else await route.abort();
    });
    await page.goto(app.origin);
    await page.evaluate("window.addEventListener('keydown',e=>{if(e.ctrlKey && e.key==='Enter')fetch('/send',{method:'POST'}).catch(()=>{});},false)");
    const failed=page.waitForEvent('requestfailed',{predicate:r=>r.url()===app.origin+'/send',timeout:5000});
    await page.keyboard.press('Control+Enter');await failed;assert.equal(attempts,1);
  }finally{await ctx.close();}
}finally{try{const stats=await app.close();assert.equal(stats.denied,0);assert.equal(stats.apiReads,2);}finally{await browser.close();}}
const direct=await service();
try{const r=await fetch(direct.origin+'/send',{method:'POST'});assert.equal(r.status,403);}
finally{const stats=await direct.close();assert.equal(stats.denied,1);assert.equal(stats.apiReads,0);}
console.log('通过：双视口目录与选择；快捷键负向请求已拦截，服务收到 0；第二个独立服务直接拒绝空 POST。');
