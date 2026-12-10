import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { executeApprovedApiPlan, makeDeclarativeApiTemplates } from './declarative-api.js';

it('真实本机响应决定通过与失败；摘要漂移不产生请求，未执行步骤不记为成功', async () => {
  let calls = 0, ready = true;
  const server = createServer((_req, res) => {
    calls++;
    res.writeHead(200, {'content-type':'application/json'}).end(JSON.stringify({ready}));
  });
  try {
    await new Promise<void>((ok,bad) => { server.once('error',bad); server.listen(0,'127.0.0.1',ok); });
    const address=server.address(); if (!address || typeof address==='string') throw Error();
    const bytes=Buffer.from(JSON.stringify({version:1,target:`http://127.0.0.1:${address.port}/`,steps:[
      {id:'availability',path:'/room',expect:{status:200,json:{field:'ready',value:true}}},
      {id:'done',path:'/complete',expect:{status:200}}
    ]}));
    const sha=createHash('sha256').update(bytes).digest('hex');
    await expect(executeApprovedApiPlan(Buffer.concat([bytes,Buffer.from(' ')]),sha)).rejects.toThrow('摘要');
    expect(calls).toBe(0);
    expect((await executeApprovedApiPlan(bytes,sha)).outcome).toBe('passed');
    ready=false;
    const failed=await executeApprovedApiPlan(bytes,sha);
    expect(failed.planSHA256).toBe(sha);
    expect(failed.steps.map(s=>s.status)).toEqual(['failed','not-run']);
    expect(failed.steps[0]).toMatchObject({httpStatus:200,statusMatched:true,jsonMatched:false,reason:'field'});
    expect(calls).toBe(3);
    ready=true;
    expect((await executeApprovedApiPlan(bytes,sha)).outcome).toBe('passed');
  } finally {
    if (server.listening) await new Promise<void>((ok,bad)=>server.close(err=>err?bad(err):ok()));
  }
});

it('模板固定单一项目、受审计划及附件，不接受可执行文本参数', () => {
  const args={adapterPath:resolve('dist/adapters/playwright/declarative-api.js'),caseId:'tc-declarative-api',approvedSHA256:'a'.repeat(64)};
  const {config,wrapper}=makeDeclarativeApiTemplates(args);
  expect(config).toContain("testMatch:'declarative-api.spec.mjs'");
  expect(wrapper).toContain("'./approved-plan.json'");
  expect(wrapper).toContain("info.attach('declarative-api-observations'");
  expect(wrapper).toContain(args.approvedSHA256);
  expect(()=>makeDeclarativeApiTemplates({...args,caseId:'invalid'})).toThrow();
});
