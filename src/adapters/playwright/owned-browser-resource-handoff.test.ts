import {expect,it} from 'vitest';
import {probeOwnedBrowserResourceHandoff,withOwnedHandoffTransport} from './owned-browser-resource-handoff.js';
const origin='https://synthetic.test.invalid';
const live=it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_OWNED_HANDOFF_PROBE!=='1');
it('入口拒绝调用者传入目标',async()=>{
  await expect(Reflect.apply(probeOwnedBrowserResourceHandoff,undefined,['untrusted'])).rejects.toThrow();
});
live('固定资源按请求传输真实字节并对账；这是传输实证，不是浏览器实证',async()=>{
  const result=await withOwnedHandoffTransport(async pull=>{
    const requests=[['/','document'],['/style.css','stylesheet'],['/app.js','script'],['/state.json','fetch']] as const;
    const results=[];
    for(const [path,resourceType] of requests){const body=await pull({method:'GET',url:origin+path,resourceType});results.push(body.body);}
    expect(results[0]!.toString()).toContain('href="/style.css"');
    expect(results[1]!.toString()).toContain('gap:13px');
    expect(results[2]!.toString()).toContain("fetch('/state.json')");
    expect(JSON.parse(results[3]!.toString())).toEqual({label:'合成就绪'});
    return results.reduce((n,b)=>n+b.length,0);
  });
  expect(result.serverRequests).toBe(4);expect(result.mediatorHttpRequests).toBe(4);
  expect(result.outcome).toBe(result.transferredBytes);
});
live('同会话越权资源与重复资源不进入后续取件',async()=>{
  await expect(withOwnedHandoffTransport(pull=>pull({method:'GET',url:origin+'/unknown',resourceType:'fetch'}))).rejects.toThrow();
  await expect(withOwnedHandoffTransport(async pull=>{
    const r={method:'GET',url:origin+'/',resourceType:'document'};await pull(r);await pull(r);
  })).rejects.toThrow();
});
live('受约束浏览器实际交接必须四项完成，否则如实记录阻断',async()=>{
  const receipt=await probeOwnedBrowserResourceHandoff();console.info('owned-browser-handoff:',JSON.stringify(receipt));
  expect(receipt.productionHttp).toBe('blocked');
  if('outcome' in receipt&&receipt.outcome.status==='observed'){
    expect(receipt.mediatorHttpRequests).toBe(4);expect(receipt.serverRequests).toBe(4);
    expect(receipt.outcome).toMatchObject({routed:4,cssComputed:true,asyncStateChanged:true});
  }else{
    expect('outcome' in receipt&&receipt.outcome.status==='blocked'||'status' in receipt&&(receipt.status==='unsupported'||receipt.status==='blocked')).toBe(true);
  }
});
