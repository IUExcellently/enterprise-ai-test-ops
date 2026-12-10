import { chromium, type Page } from 'playwright-core';
import { expect,it,vi } from 'vitest';
import { assertPageOverflow } from './web-ui-assertion.js';

const pageWith=(...values:unknown[])=>{
  let i=0;
  const dispose=vi.fn();
  const locator=vi.fn(()=>({elementHandle:()=>Promise.resolve({evaluate:()=>Promise.resolve(values[Math.min(i++,values.length-1)]),dispose})}));
  return {page:{locator} as unknown as Page,locator,dispose};
};
it('阈值先于任何页面读取检查，边界上的宽度差可以通过',async()=>{
  const {page,locator}=pageWith([375,377]);
  for(const invalid of [-1,9,1.1,NaN,Infinity])await expect(assertPageOverflow(page,invalid)).rejects.toThrow(RangeError);
  expect(locator).not.toHaveBeenCalled();
  expect(await assertPageOverflow(page,2)).toMatchObject({status:'passed',overflowPx:2});
  expect(await assertPageOverflow(page,1)).toMatchObject({status:'failed',overflowPx:2});
});
it('布局不稳定或宽度超界为不可判定，不保留原始页面/异常字符串',async()=>{
  const a=pageWith([375,375],[375,376]);
  expect(await assertPageOverflow(a.page,0)).toEqual({kind:'page-horizontal-overflow',status:'indeterminate',maxOverflowPx:0,reason:'unobservable'});
  expect(a.dispose).toHaveBeenCalledOnce();
  const b=pageWith([375,65536]);
  expect(await assertPageOverflow(b.page,0)).toEqual({kind:'page-horizontal-overflow',status:'indeterminate',maxOverflowPx:0,reason:'out-of-range'});
});
it.skipIf(process.env.TESTOPS_UI_BRIDGE_PROBE!=='1')('离线真实 Chromium：窄屏合法局部滚动与真实文档溢出，各自得到确定结论',async()=>{
  const browser=await chromium.launch({headless:true});
  try {
    const ctx=await browser.newContext({viewport:{width:375,height:700},offline:true,javaScriptEnabled:false,serviceWorkers:'block'});
    try {
      await ctx.route('**/*',route=>route.abort());
      const page=await ctx.newPage();
      for(const [markup,status,width] of [
        ['<section style="overflow:auto"><div style="width:600px">局部</div></section>','passed',375],
        ['<div style="width:600px">示例</div>','failed',600],
      ] as const) {
        await page.setContent('<!doctype html><meta charset="utf-8"><style>html,body{margin:0}</style>'+markup);
        expect(await assertPageOverflow(page,0)).toEqual({kind:'page-horizontal-overflow',status,maxOverflowPx:0,viewportWidth:375,scrollWidth:width,overflowPx:width-375});
      }
    } finally {await ctx.close();}
  } finally {await browser.close();}
},20000);
