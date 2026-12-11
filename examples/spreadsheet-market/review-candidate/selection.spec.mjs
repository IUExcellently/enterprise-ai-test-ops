// 待人工审核；只与冻结的合成目录配对。项目浏览器不继承任何已登录会话。
import { unlinkSync,writeFileSync } from 'node:fs';
import { chromium,expect,test } from '@playwright/test';

// Playwright 为不注入 page 夹具要求空解构。
// eslint-disable-next-line no-empty-pattern
test('选择北风助手后即停止',{tag:'@tc-sheet-ab0e6c1a9332ba66844c0357831ca637'},async ({},info)=>{
  const target=new URL(process.env.TESTOPS_BASE_URL??'http://invalid.invalid');
  if(target.origin!==target.href.replace(/\/$/u,'')||target.protocol!=='http:'||target.hostname!=='127.0.0.1'||!target.port)
    throw new Error('拒绝非授权环回源');
  const viewport=info.project.use.viewport;
  if(!viewport||![[1440,900],[390,844]].some(([width,height])=>viewport.width===width&&viewport.height===height))
    throw new Error('缺少已知合成视口');
  const mobile=info.project.name==='mobile';
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const context=await browser.newContext({viewport,deviceScaleFactor:1,hasTouch:mobile,isMobile:mobile,serviceWorkers:'block'});
    const page=await context.newPage();
    let denied=0, apiReads=0, finished=false;
    const allow=new Set(['/','/api/experts']);
    await context.route('**/*',async route=>{
      const req=route.request(), url=new URL(req.url());
      const transportAllowed=url.origin===target.origin && !url.search && req.method()==='GET' &&
        (allow.has(url.pathname)||/^\/assets\/index-[A-Za-z0-9_-]+\.(js|css)$/u.test(url.pathname));
      if(finished||!transportAllowed){denied++;await route.abort();return;}
      if(url.pathname==='/api/experts')apiReads++;
      const response=await route.fetch({maxRedirects:0,timeout:4000});
      if(response.status()>=300&&response.status()<400){denied++;await route.abort();return;}
      await route.fulfill({response});
    });
    // 只用自建 browser context，不使用 page fixture，避免自动错误摘要；候选不采集 Trace / Video。
    let result;
    try{
      await page.goto(target.origin+'/',{waitUntil:'networkidle'});
      const measured=await page.evaluate(()=>{
        const w=/** @type {{innerWidth:number,innerHeight:number,devicePixelRatio:number,navigator:{maxTouchPoints:number,userAgent:string},visualViewport?:{scale:number}}} */(/** @type {unknown} */(globalThis));
        return {width:w.innerWidth,height:w.innerHeight,dpr:w.devicePixelRatio,touch:w.navigator.maxTouchPoints>0,scale:w.visualViewport?.scale,ua:w.navigator.userAgent};
      });
      const {ua,...dimensions}=measured;
      expect(dimensions,'视口、缩放与触摸模拟须匹配').toEqual({...viewport,dpr:1,touch:mobile,scale:1});
      await page.getByRole('button',{name:'打开示例目录',exact:true}).click();
      await expect(page.getByRole('heading',{name:'示例目录',exact:true}),'table-step-1-line-1').toBeVisible();
      await page.getByRole('button',{name:'选中北风助手',exact:true}).click();
      finished=true;
      try{
        await expect(page.getByRole('textbox',{name:'输入框',exact:true}),'table-step-2-line-2').toHaveValue('北风助手');
      }catch(error){result=error;}
      expect(denied,'不允许越界请求').toBe(0);
      expect(apiReads,'页面必须真实读取合成目录').toBeGreaterThan(0);
      const receipt=info.outputPath("table-observation.json");
      writeFileSync(receipt,JSON.stringify({version:1,configuration:info.project.name,dimensions,ua,
        browser:"Google Chrome",browserVersion:browser.version(),os:process.platform,mode:"headless",
        apiReads,denied,selectionMatched:result===undefined})+"\n",{flag:"wx",mode:0o600});
      try{await info.attach("table-observation",{path:receipt,contentType:"application/json"});}finally{unlinkSync(receipt);}
      if(result){
        const path=info.outputPath("table-failure-selection.png");
        await page.screenshot({path,animations:"disabled"});
        try{await info.attach("table-failure-selection",{path,contentType:"image/png"});}finally{unlinkSync(path);}
        throw result instanceof Error?result:new Error('原选择断言失败');
      }
    }finally{await context.close();}
  }finally{await browser.close();}
});
