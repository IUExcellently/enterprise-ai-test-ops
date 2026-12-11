import {chromium} from 'playwright-core';
import {expect,it} from 'vitest';
import {createSyntheticSemanticScope,readFunctionalStructure} from './functional-structure.js';

const origin='https://inventory.test';
const chrome=it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
async function fixture(html:string,labels?:string[],source?:string){
  const browser=await chromium.launch({...(process.env.TESTOPS_TEST_CHROMIUM_PATH?{executablePath:process.env.TESTOPS_TEST_CHROMIUM_PATH}:{channel:'chrome'}),args:['--disable-background-networking','--disable-sync']});
  try{
    const ctx=await browser.newContext({javaScriptEnabled:false,offline:true,serviceWorkers:'block'});
    await ctx.route('**/*',r=>r.request().url()===origin+'/'&&r.request().isNavigationRequest()?
      r.fulfill({body:html,contentType:'text/html; charset=utf-8',headers:{'content-security-policy':"default-src 'none'; form-action 'none'; base-uri 'none'"}}):r.abort());
    const page=await ctx.newPage();await page.goto(origin+'/');
    return await readFunctionalStructure(page,{origin,...(source===undefined?{}:{...createSyntheticSemanticScope(origin,source),includeNativeBindings:true as const}),...(labels?{allowedLabels:labels}:{})});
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
chrome('分组字段、原生折叠及语义弹窗只读观测，不把普通侧栏当作弹窗',async()=>{
  const r=await fixture('<fieldset><input type="date" value="2025-03-01"></fieldset><details><summary>更多</summary></details><details open><summary>详情</summary></details><dialog open><button>关闭</button></dialog><aside><button>其他</button></aside><div role="tab" aria-selected="true">列表</div>',['更多','详情','关闭','其他','列表']);
  expect(r.controls).toEqual(expect.arrayContaining([
    expect.objectContaining({region:'group',field:expect.objectContaining({type:'date'}) as unknown}),
    expect.objectContaining({name:'更多',expanded:false}),expect.objectContaining({name:'详情',expanded:true}),
    expect.objectContaining({name:'关闭',region:'dialog'}),expect.objectContaining({name:'其他',region:'region'}),
    expect.objectContaining({role:'tab',selected:true}),
  ]));
  expect(JSON.stringify(r)).not.toContain('2025-03-01');
});

chrome('可信静态合成文档逐元素公开语义，不必向决策方提供名称清单',async()=>{
  const html='<main><h2 data-testops-public-label="盘点工单">盘点工单</h2><button aria-label="重新核算" data-testops-public-label="重新核算"></button><button>重新核算</button><input value="客户私密值" placeholder="客户编号"><button data-testops-public-label="确认">姓名王某</button><details><summary>折叠</summary><summary>备用</summary></details></main>';
  const s=await fixture(html,undefined,html);
  const main=s.controls.find(c=>c.role==='main')!;
  expect(s.controls.find(c=>c.role==='heading')).toMatchObject({name:'盘点工单',headingLevel:2,parentId:main.id});
  expect(s.controls.filter(c=>c.role==='button').map(c=>c.name)).toEqual(['重新核算',null,null]);
  expect(s.controls.filter(c=>c.role==='summary').map(c=>c.nativeSummaryOrdinal)).toContain(0);
  expect(JSON.stringify(s)).not.toMatch(/客户|王某|备用/u);
  const legacy=await fixture(html);
  expect(legacy.controls.every(c=>c.name===null&&!('parentId' in c)&&!('nativeSummaryOrdinal' in c))).toBe(true);
},30000);

it('不接受伪造来源令牌或跨来源语义，超过公开名称预算时拒绝',async()=>{
  const {syntheticSource}=createSyntheticSemanticScope(origin,'<h2>未知</h2>');
  const fake={} as Parameters<typeof readFunctionalStructure>[0];
  await expect(readFunctionalStructure(fake,{origin,syntheticSource:{}})).rejects.toThrow('unavailable');
  await expect(readFunctionalStructure(fake,{origin:'https://other.test',syntheticSource:syntheticSource!})).rejects.toThrow('unavailable');
  expect(()=>createSyntheticSemanticScope(origin,Array.from({length:65},(_,i)=>'<b data-testops-public-label="标题'+i+'">').join(''))).toThrow('unavailable');
});
