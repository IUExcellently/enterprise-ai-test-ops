import {chromium} from 'playwright-core';
import {expect,it} from 'vitest';
import {compareRenderedStyles,digestStyleBaseline,type StyleBaseline,type StylePage} from './rendered.js';
const context={width:375,height:900,dpr:1,language:'zh-CN',state:'selected',browser:'fixture-chrome',dataRevision:'synthetic',fontRevision:'fixture',motion:'off',scrollX:0,scrollY:0};
const baseline:StyleBaseline={version:1,referenceRevision:'fixture-v1',context,scale:1,targets:[{testId:'action',rules:[
  {property:'padding-left',expected:12,tolerance:1},{property:'color',expected:'rgb(1, 2, 3)'},{property:'display',expected:'block'}]}]};
const view={width:375,height:900,dpr:1,scale:1,language:'zh-CN',scrollX:0,scrollY:0};
const fake=(values:(string|number|null)[],v=view):StylePage=>({evaluate(){return Promise.resolve({view:v,targets:[{testId:'action',reason:null,values}]});}});
it('审核摘要绑定来源、状态、定位、属性和容差；不准入时不读取页面',async()=>{
  let calls=0;const never:StylePage={evaluate(){calls++;return Promise.reject(Error('不应到达'));}};
  const digest=digestStyleBaseline(baseline);
  for(const change of [{referenceRevision:'changed'},{context:{...context,state:'disabled'}},{scale:2},{targets:[{...baseline.targets[0]!,testId:'other'}]}])
    expect((await compareRenderedStyles(never,{...baseline,...change},digest,context)).status).toBe('indeterminate');
  expect((await compareRenderedStyles(never,baseline,digest,{...context,dataRevision:'other'})).status).toBe('indeterminate');
  const bad=structuredClone(baseline);bad.targets[0]!.rules[0]={property:'background-image',expected:'private'} as unknown as typeof bad.targets[0]['rules'][number];
  expect(()=>digestStyleBaseline(bad)).toThrow();
  expect(calls).toBe(0);
});
it('已知超差独立保留；未知色彩或单位不当作通过',async()=>{
  const digest=digestStyleBaseline(baseline);
  expect((await compareRenderedStyles(fake([13,'rgb(1, 2, 3)','block']),baseline,digest,context)).status).toBe('passed');
  const r=await compareRenderedStyles(fake([14,null,'block']),baseline,digest,context);
  expect(r.differences).toEqual([{testId:'action',property:'padding-left',expected:12,actual:14,delta:2}]);expect(r.status).toBe('failed');expect(r.reasons).toHaveLength(1);
  expect((await compareRenderedStyles(fake([12,'url(private)','block']),baseline,digest,context)).status).toBe('indeterminate');
});
it('真实视口、缩放与语言必须独立匹配',async()=>{
  for(const [k,v] of Object.entries(view))expect((await compareRenderedStyles(fake([12,'rgb(1, 2, 3)','block'],{...view,[k]:typeof v==='number'?v+1:'en'}),baseline,digestStyleBaseline(baseline),context)).status).toBe('indeterminate');
});
it.skipIf(process.env.TESTOPS_UI_REFERENCE_PROBE!=='1')('独立 Chrome 静态内存页：正常、颜色和间距故障、重复、缺失、恢复',async()=>{
  const browser=await chromium.launch({channel:'chrome',headless:true});
  try{
    const ctx=await browser.newContext({viewport:{width:375,height:900},deviceScaleFactor:1,serviceWorkers:'block'});
    let requests=0;await ctx.route('**/*',r=>{requests++;return r.abort();});
    const page=await ctx.newPage();
    const actualContext={...context,browser:browser.version()};const b={...baseline,context:actualContext},d=digestStyleBaseline(b);
    for(const [count,padding,color,st] of [[1,12,'rgb(1, 2, 3)','passed'],[1,16,'rgb(4, 5, 6)','failed'],[2,12,'rgb(1, 2, 3)','indeterminate'],[0,12,'rgb(1, 2, 3)','indeterminate'],[1,12,'rgb(1, 2, 3)','passed']] as const){
      await page.setContent('<!doctype html><html lang="zh-CN"><style>button{display:block;color:'+color+';padding-left:'+padding+'px}</style>'+('<button data-testid="action">不采集此内容</button>').repeat(count)+'</html>');
      const r=await compareRenderedStyles(page,b,d,actualContext);expect(r.status).toBe(st);expect(JSON.stringify(r)).not.toContain('不采集此内容');
      if(st==='failed')expect(r.differences.map(x=>x.property)).toEqual(['padding-left','color']);
    }
    expect(requests).toBe(0);
  }finally{await browser.close();}
},20000);
