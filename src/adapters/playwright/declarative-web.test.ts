import { createHash } from 'node:crypto';
import type { Browser,Route } from 'playwright';
import { beforeEach,expect,it,vi } from 'vitest';
import { observeDeclarativeWebViewport } from './declarative-web.js';
import { syntheticHtml } from './synthetic-form.js';
vi.mock('./synthetic-form.js',()=>({syntheticHtml:vi.fn()}));
const target='http://127.0.0.1:21888/form';
const bytes=Buffer.from(JSON.stringify({planVersion:1,fixture:'profile-v1',steps:[
  {op:'fill',role:'textbox',length:3},{op:'expect-value',role:'textbox',length:3},
  {op:'click',role:'button'},{op:'expect-text',role:'status',text:'Saved'}
]}));
const input={bytes,target,expectedPlanSha256:createHash('sha256').update(bytes).digest('hex'),viewport:{width:375,height:812}};
beforeEach(()=>{vi.mocked(syntheticHtml).mockReset().mockResolvedValue('<input name="nick" maxlength="8">');});
function mock(options:{wrongValue?:boolean;badBody?:boolean;badURL?:boolean;error?:boolean}={}){
  const frame={},close=vi.fn(),abort=vi.fn();
  let handle:(r:Route)=>Promise<void>;
  const nav=async(method:string,body:string|null)=>{
    let status=0;
    await handle({request:()=>({url:()=>options.badURL?target+'/extra':target,method:()=>method,postData:()=>body,redirectedFrom:()=>null,isNavigationRequest:()=>true,resourceType:()=>'document',frame:()=>frame,headers:()=>({'content-type':'application/x-www-form-urlencoded'})}),abort:()=>{abort();return Promise.resolve();},fulfill:()=>{status=200;return Promise.resolve();}} as unknown as Route);
    return {status:()=>status};
  };
  const page={on:vi.fn(),frames:()=>[frame],mainFrame:()=>frame,url:()=>target,goto:()=>nav('GET',null),
    waitForNavigation:()=>Promise.resolve({status:()=>200}),getByRole:()=>({
      fill:()=>options.error?Promise.reject(new Error('secret-should-not-leak')):Promise.resolve(),
      inputValue:()=>Promise.resolve(options.wrongValue?'sensitive-value':'AAA'),
      click:async()=>{await nav('POST',options.badBody?'nick=BAD':'nick=AAA');},
      textContent:()=>Promise.resolve('Saved')
    })};
  const newContext=vi.fn(()=>Promise.resolve({on:vi.fn(),setDefaultTimeout:vi.fn(),setDefaultNavigationTimeout:vi.fn(),
    newPage:()=>Promise.resolve(page),routeWebSocket:vi.fn(),route:(_:string,h:typeof handle)=>{handle=h;return Promise.resolve();},close}));
  return {browser:{newContext} as unknown as Browser,close,abort,newContext};
}
it('固定主框架 GET 与定形 POST 均由协议校验，不访问真实浏览器',async()=>{
  const m=mock();const r=await observeDeclarativeWebViewport(m.browser,input);
  expect(r.steps.map(s=>s.status)).toEqual(['passed','passed','passed','passed']);
  expect(r.outcome).toBe('passed');expect(vi.mocked(syntheticHtml).mock.calls).toEqual([[target,'GET',null],[target,'POST','nick=AAA']]);
  expect(m.close).toHaveBeenCalledOnce();expect(m.newContext).toHaveBeenCalledWith(expect.objectContaining({javaScriptEnabled:false,serviceWorkers:'block',acceptDownloads:false}));
});
it('断言失败保留未运行步骤，另一个视口独立执行',async()=>{
  const r=await observeDeclarativeWebViewport(mock({wrongValue:true}).browser,input);
  expect(r.outcome).toBe('failed');expect(r.steps.map(s=>s.status)).toEqual(['passed','failed','not-run','not-run']);
  expect(r.steps[1]?.observed).toBe('unexpected');expect(JSON.stringify(r)).not.toContain('sensitive-value');
  const other=await observeDeclarativeWebViewport(mock().browser,{...input,viewport:{width:1024,height:768}});
  expect(other.viewport.width).toBe(1024);expect(other.outcome).toBe('passed');
});
it('浏览器异常不是断言失败，异常文本不入报告',async()=>{
  const r=await observeDeclarativeWebViewport(mock({error:true}).browser,input);
  expect(r.steps.map(s=>s.status)).toEqual(['error','not-run','not-run','not-run']);
  expect(r.error).toBe('browser-error');expect(JSON.stringify(r)).not.toContain('secret');
});
it.each([['badURL',0],['badBody',1]] as const)('阻断越界请求 %s',async(k,n)=>{
  const m=mock({[k]:true});const r=await observeDeclarativeWebViewport(m.browser,input);
  expect(r.error).toBe('boundary-denied');expect(m.abort).toHaveBeenCalledOnce();expect(syntheticHtml).toHaveBeenCalledTimes(n);
  expect(r.steps.map(s=>s.status)).toEqual(k==='badURL'?Array(4).fill('not-run'):['passed','passed','error','not-run']);
});
it('原始计划字节、目标或视口不匹配时不创建上下文',async()=>{
  const m=mock();
  for (const change of [{bytes:Buffer.concat([bytes,Buffer.from(' ')])},{target:'https://example.test/form'},{viewport:{width:-1,height:10}}])
    await expect(observeDeclarativeWebViewport(m.browser,{...input,...change})).rejects.toThrow();
  expect(m.newContext).not.toHaveBeenCalled();
});

it('仅确定断言失败时尝试受信回调，捕获失败不会抹去断言失败',async()=>{
  const onFailure=vi.fn().mockResolvedValue(undefined);
  const good=await observeDeclarativeWebViewport(mock().browser,{...input,onFailure});
  expect(onFailure).not.toHaveBeenCalled();expect(good.evidenceCaptured).toBeUndefined();
  const fail=()=>observeDeclarativeWebViewport(mock({wrongValue:true}).browser,{...input,onFailure});
  expect((await fail()).evidenceCaptured).toBe(true);
  onFailure.mockRejectedValue(new Error('private detail'));
  expect(await fail()).toMatchObject({outcome:'failed',error:'evidence-error',evidenceCaptured:false});
});
