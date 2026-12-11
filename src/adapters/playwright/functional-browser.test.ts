import {expect,it} from 'vitest';
import {exploreMemoryBrowser,type FunctionalHostView,type MemoryBrowserFixture} from './functional-browser.js';

const budget={maxActions:5,maxRequests:12,timeoutMs:18000,width:1100,height:800};
const doc=(path:string,body:string)=>({path,kind:'document' as const,body:'<!doctype html><meta charset=utf-8>'+body});
const staff:MemoryBrowserFixture={targetId:'staff',entryUrl:'https://staff.test/entry',labels:['Administration','Users','Member detail','Search','Status','Ban'],
  resources:[doc('/entry','<header><nav><a href="/admin">Administration</a></nav></header>'),
    doc('/admin','<aside><nav><a href="/members">Users</a></nav></aside>'),
    doc('/members','<main><form><label>Search<input type="search" minlength="2" maxlength="30"></label><label>Status<select><option>Active</option><option>Disabled</option></select></label></form><table><tr><td><a href="/profile">Member detail</a></td></tr></table></main>'),
    doc('/profile','<main><button type="submit">Ban</button></main>')]};
const orders:MemoryBrowserFixture={targetId:'orders',entryUrl:'https://orders.test/hub',labels:['Requests','View request','Quantity','Approve','Choose'],
  resources:[doc('/hub','<main><section><a href="/requests">Requests</a></section></main>'),
    doc('/requests','<article><script src="/ui.js"></script></article>'),
    {path:'/ui.js',kind:'script',body:"const a=document.createElement('a'); a.href='/sheet'; a.textContent='View request';document.querySelector('article').append(a);"},
    doc('/sheet','<section role="dialog"><input type="number" min="1" max="9" aria-label="Quantity"><div role="combobox" aria-label="Choose" aria-expanded="false">Choose</div><button>Approve</button></section>')]};

function choice(v:FunctionalHostView,controlId:string,action:string){
  const {sessionId,targetId,observationId,stateId}=v.frame;return {sessionId,targetId,observationId,stateId,controlId,action};
}
it('未获入口许可不创建浏览器，非合成入口被拒绝',async()=>{
  const result=await exploreMemoryBrowser(staff,budget,()=>false,()=>{throw Error('不应请求建议');});
  expect(result).toMatchObject({stop:'authorization',frames:[],requests:0,formal:false});
  await expect(exploreMemoryBrowser({...staff,entryUrl:'https://outside.invalid/entry'},budget,()=>true,()=>null)).rejects.toThrow();
});

const chrome=it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
chrome.each([[staff,3],[orders,2]] as const)('同一适配器按动态发现的可见链接下钻，阻止按钮执行',async(fixture,hops)=>{
  // 决策替身仅使用本次观察。无路由清单、业务名称、固定控件或业务动作顺序。
  const seenRoles=new Set<string>();
  const result=await exploreMemoryBrowser(fixture,budget,()=>true,v=>{
    for(const c of v.structure.controls){expect(c.path).toBeNull();seenRoles.add(c.role);}
    const link=v.frame.candidates.find(c=>c.action==='navigate');
    if(link)return choice(v,link.controlId,'navigate');
    const button=v.structure.controls.find(c=>c.role==='button');
    return button?choice(v,button.id,'navigate'):null;
  });
  expect(result).toMatchObject({stop:'denied',denial:'not-permitted',formal:false,unverifiedAction:null});
  expect(result.actions).toHaveLength(hops);expect(result.graph?.checkpoint.edges).toHaveLength(hops);
  expect(result.audit.at(-1)?.reason).toBe('not-permitted');
  expect(result.graph?.checkpoint.edges[0]?.action).toMatch(/^navigate-c-[1-9]/u);
  expect(seenRoles.has('combobox')).toBe(true);
  expect(JSON.stringify(result)).not.toContain('document.createElement');
},30000);

chrome('外部链接、未列入的页面和认证页面均不能作为继续操作许可',async()=>{
  const f:MemoryBrowserFixture={targetId:'login',entryUrl:'https://memory.test/',labels:[],resources:[
    doc('/','<a href="https://other.invalid/outside">external</a><a href="/missing">not granted</a><a href="/login">login</a>'),
    doc('/login','<input type="password" value="DO-NOT-LEAK">')]};
  const result=await exploreMemoryBrowser(f,budget,()=>true,v=>{
    const offered=v.frame.candidates.filter(c=>c.action==='navigate');expect(offered).toHaveLength(1);
    return choice(v,offered[0]!.controlId,'navigate');
  });
  expect(result).toMatchObject({stop:'authentication',unverifiedAction:'navigate',requests:2});
  expect(result.graph?.checkpoint.edges).toHaveLength(0);
  expect(JSON.stringify(result)).not.toContain('DO-NOT-LEAK');
},30000);

chrome('页面自动加载未批准资源时中止，不把该页面记为成功观察',async()=>{
  const fixture:MemoryBrowserFixture={targetId:'resource-policy',entryUrl:'https://resources.test/',labels:[],
    resources:[doc('/','<main>合成页面</main><script src="/unknown.js"></script>')]};
  const result=await exploreMemoryBrowser(fixture,budget,()=>true,()=>{throw Error('不应发起决策');});
  expect(result).toMatchObject({stop:'policy',frames:[],actions:[],requests:2,formal:false,graph:null});
},30000);

chrome('超过状态图的控件预算时保留未完成，不默默截去控件',async()=>{
  const f:MemoryBrowserFixture={targetId:'many-controls',entryUrl:'https://large.test/',labels:[],resources:[doc('/','<button>B</button>'.repeat(33))]};
  expect(await exploreMemoryBrowser(f,budget,()=>true,()=>{throw Error('不应发起决策');})).toMatchObject({stop:'incomplete',frames:[],graph:null});
},30000);

chrome.each([
  '<main><details><summary>Options</summary><button>Inside</button></details></main>',
  '<header><nav><ul><li><details><summary>Filters</summary><form><input aria-label="Query"></form></details></li></ul></nav></header>'
])('纯内存文档的原生展开和收起均以新结构读回，不调用页面事件',async html=>{
  const fixture:MemoryBrowserFixture={nativeDisclosure:true,targetId:'disclosures',entryUrl:'https://folds.test/',labels:[],
    resources:[doc('/',html)]};
  let turn=0;
  const result=await exploreMemoryBrowser(fixture,budget,()=>true,v=>{
    expect(JSON.stringify(v)).not.toContain('nativeSummaryOrdinal');
    if(turn===2)return null;
    const op=turn++===0?'expand-disclosure':'collapse-disclosure';
    const offered=v.frame.candidates.find(c=>c.action===op);expect(offered).toBeDefined();
    return choice(v,offered!.controlId,op);
  });
  expect(result).toMatchObject({stop:'complete',requests:1,actions:['expand-disclosure','collapse-disclosure'],unverifiedAction:null});
  expect(result.frames.map(v=>v.structure.controls.find(c=>c.role==='summary')?.expanded)).toEqual([false,true,false]);
  expect(result.graph?.checkpoint.edges).toHaveLength(2);
},30000);

chrome('伪摘要、具名互斥组与过期观察都不授予动作，授权拒绝不生成边',async()=>{
  const f:MemoryBrowserFixture={nativeDisclosure:true,targetId:'only',entryUrl:'https://only.test/',labels:[],
    resources:[doc('/','<div role="summary" aria-expanded="false">Fake</div><details name="shared"><summary>Group</summary></details><details><summary>Allow</summary></details>')]};
  const decide=(v:FunctionalHostView)=>{
    const offered=v.frame.candidates.filter(c=>c.action==='expand-disclosure');expect(offered).toHaveLength(1);
    return choice(v,offered[0]!.controlId,'expand-disclosure');
  };
  const no=await exploreMemoryBrowser(f,budget,op=>op!=='expand-disclosure',decide);
  expect(no.stop).toBe('authorization');expect(no.graph?.checkpoint.edges).toHaveLength(0);
  const stale=await exploreMemoryBrowser(f,budget,()=>true,v=>({...decide(v),observationId:'stale'}));
  expect(stale).toMatchObject({stop:'denied',denial:'stale-binding',actions:[]});expect(stale.graph?.checkpoint.edges).toHaveLength(0);
},30000);

chrome('原生折叠项定位不穿透开放 Shadow DOM，观测编号始终指向同一节点',async()=>{
  const html='<main><div><template shadowrootmode="open"><details><summary>Shadow</summary><button>Hidden scope</button></details></template></div>'+
    '<details><summary data-testops-public-label="Options">Options</summary><button>Inside</button></details></main>';
  const f:MemoryBrowserFixture={nativeDisclosure:true,targetId:'scoped-light',entryUrl:'https://scoped.test/',labels:[],resources:[doc('/',html)]};
  const actual=await exploreMemoryBrowser(f,budget,()=>true,v=>{
    const item=v.structure.controls.find(c=>c.role==='summary');
    expect(item?.name).toBe('Options');
    const op=v.frame.candidates.find(c=>c.action==='expand-disclosure');
    return op?choice(v,op.controlId,op.action):null;
  });
  expect(actual.actions).toEqual(['expand-disclosure']);
  expect(actual.frames.map(v=>v.structure.controls.find(c=>c.role==='summary')?.expanded)).toEqual([false,true]);
  expect(actual.graph?.checkpoint.edges).toHaveLength(1);
  expect(JSON.stringify(actual)).not.toContain('Shadow');
},30000);
