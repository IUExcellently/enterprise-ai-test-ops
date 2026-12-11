import {chromium} from 'playwright-core';
import {expect,it} from 'vitest';
import {readFunctionalStructure} from './functional-structure.js';

const origin='https://inventory.test';
const chrome=it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
async function fixture(html:string,labels?:string[]){
  const browser=await chromium.launch({channel:'chrome',args:['--disable-background-networking','--disable-sync']});
  try{
    const ctx=await browser.newContext({javaScriptEnabled:false,offline:true,serviceWorkers:'block'});
    await ctx.route('**/*',r=>r.request().url()===origin+'/'&&r.request().isNavigationRequest()?
      r.fulfill({body:html,contentType:'text/html; charset=utf-8',headers:{'content-security-policy':"default-src 'none'; form-action 'none'; base-uri 'none'"}}):r.abort());
    const page=await ctx.newPage();await page.goto(origin+'/');
    return await readFunctionalStructure(page,{origin,...(labels?{allowedLabels:labels}:{})});
  }finally{await browser.close();}
}
chrome('普通表单、可到达链接和选项按许可提取，不回显值或隐私正文',async()=>{
  const r=await fixture('<main><nav><a href="/inventory">库存</a><a href="https://outside.invalid/secret">电子邮件</a></nav><form><label>搜索<input type="search" maxlength="32" required placeholder="请输入" value="SECRET-INPUT"></label><select aria-label="状态"><option value="SECRET-FIELD">启用</option><option>SECRET-OTHER</option></select><div role="switch" aria-disabled="true" aria-label="同步"></div><button hidden>HIDDEN-TEXT</button></form></main>',['库存','搜索','状态','启用','同步','请输入']);
  expect(r.controls).toEqual(expect.arrayContaining([
    expect.objectContaining({role:'link',region:'navigation',name:'库存',path:'/inventory'}),
    expect.objectContaining({role:'link',name:null,path:null}),
    expect.objectContaining({role:'searchbox',name:'搜索',field:expect.objectContaining({type:'search',required:true,maxLength:32,placeholder:'请输入'}) as unknown}),
    expect.objectContaining({role:'combobox',name:'状态',field:expect.objectContaining({options:['启用']}) as unknown}),
  ]));
  expect(JSON.stringify(r)).not.toMatch(/SECRET|HIDDEN|outside|电子邮件/u);
});
chrome('无标签许可时不回传名称，凭证/过量页面不输出局部控件',async()=>{
  const r=await fixture('<main><button aria-label="保密内容">确认</button><a target="_blank" href="/target">新页</a></main>');
  expect(r.controls.every(x=>x.name===null&&x.path===null)).toBe(true);
  expect(await fixture('<button>公共</button><input type="password" value="SECRET">')).toEqual({authBlocked:true,truncated:false,controls:[]});
  expect(await fixture('<button>下一步</button>'.repeat(65))).toEqual({authBlocked:false,truncated:true,controls:[]});
},30000);
