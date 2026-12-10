import { createServer, type RequestListener } from 'node:http';
import { once } from 'node:events';
import { expect, it } from 'vitest';
import { reviewApiPlan } from '../../core/generation/api-plan.js';
import { executeApiPlan } from './index.js';

async function fixture(handler: RequestListener, run: (target: string) => Promise<void>) {
  const server=createServer(handler);
  server.listen(0,'127.0.0.1');
  await once(server,'listening');const addr=server.address();
  if(!addr || typeof addr==='string')throw new Error();
  try{await run('http://127.0.0.1:'+addr.port+'/');}
  finally{const closed=once(server,'close');server.close();server.closeAllConnections();await closed;}
}
function plan(target:string) {
  const steps=['eta','confirm'].map(id=>({id,path:'/'+id,expect:{status:200,json:{field:'minutes',value:15}}}));
  return reviewApiPlan(Buffer.from(JSON.stringify({version:1,target,steps})));
}
it('按顺序只发送匿名 GET；业务故障与恢复有不同结果，证据不含响应原文',async()=>{
  let minutes=15;const seen:string[]=[];
  await fixture((req,res)=>{
    seen.push(String(req.method)+' '+req.url); expect(req.headers.authorization).toBeUndefined();
    expect(req.headers.cookie).toBeUndefined();res.setHeader('Content-Type','application/json');
    res.end(JSON.stringify({minutes,comment:'PRIVATE_FIXTURE_VALUE'}));
  },async target=>{
    const reviewed=plan(target);
    for(const value of [15,10,15]){
      minutes=value;const r=await executeApiPlan(reviewed);expect(r.planSHA256).toBe(reviewed.sha256);
      expect(r.steps.map(s=>s.status)).toEqual(value===15?['passed','passed']:['failed','not-run']);
      expect(r.steps[0]?.jsonMatched).toBe(value===15);
      expect(JSON.stringify(r)).not.toContain('PRIVATE_FIXTURE_VALUE');
    }
    expect(seen).toEqual(['GET /eta','GET /confirm','GET /eta','GET /eta','GET /confirm']);
  });
});
it.each(['redirect','oversize','invalid-json','encoding'] as const)('传输异常 %s 不会放行或执行下一步',async reason=>{
  let calls=0;
  await fixture((_req,res)=>{
    calls++;res.setHeader('content-type','application/json');
    if(reason==='redirect'){res.writeHead(302,{location:'/elsewhere'});res.end();}
    else if(reason==='oversize'){res.write(Buffer.alloc(16384));res.end('x');}
    else if(reason==='encoding'){res.setHeader('Content-Encoding','gzip');res.end('x');}
    else res.end('{');
  },async target=>{
    const r=await executeApiPlan(plan(target));expect(r.steps[0]).toMatchObject({status:'error',reason});
    expect(r.steps[1]?.status).toBe('not-run');expect(calls).toBe(1);
  });
});
it('进行中的取消及时销毁连接且停止后续步骤',async()=>{
  const controller=new AbortController();
  await fixture(()=>controller.abort(),async target=>{
    const r=await executeApiPlan(plan(target),controller.signal);
    expect(r.steps[0]).toMatchObject({status:'error',reason:'cancelled'});
    expect(r.steps[1]?.status).toBe('not-run');
  });
});
it('无响应时受硬超时限制',async()=>{
  await fixture(()=>{},async target=>{
    const r=await executeApiPlan(plan(target));expect(r.steps[0]).toMatchObject({status:'error',reason:'timeout'});
    expect(r.steps[1]?.status).toBe('not-run');
  });
});

it('响应重复键不可用最后一个值造成假通过',async()=>{
  await fixture((_req,res)=>{
    res.setHeader('content-type','application/json');res.end('{"minutes":42,"minutes":15}');
  },async target=>{
    const r=await executeApiPlan(plan(target));
    expect(r.steps[0]).toMatchObject({status:'error',reason:'invalid-json',jsonMatched:null});
    expect(r.steps[1]?.status).toBe('not-run');
  });
});
