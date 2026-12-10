import { createServer } from 'node:http';
import { expect,it } from 'vitest';
import { reviewPlan } from '../../core/generation/plan.js';
import { exercisePlan } from '../../adapters/playwright/functional-plan.js';
import { syntheticTarget } from '../../core/generation/target.js';
import { runPlan } from './plan.js';
import { fileURLToPath } from 'node:url';
const example=fileURLToPath(new URL('../../../openspec/changes/add-ai-case-generation-and-traceability/plan-example.json',import.meta.url));
const bytes=(expected:string)=>Buffer.from(JSON.stringify({planVersion:1,fixture:'profile-v1',names:{textbox:'Display name',button:'Apply'},steps:[{op:'fill',role:'textbox',length:3},{op:'click',role:'button'},{op:'expect-text',role:'status',text:expected}]}));
const markup=(status:string)=>'<!doctype html><html lang="en"><title>Example</title><form method="post"><label>Display name<input name="value" maxlength="8"></label><button>Apply</button></form><output role="status">'+status+'</output></html>';
it('不接受非规范地址或不同目标的批准摘要',async()=>{
  for(const s of ['http://localhost:8888/x','http://127.0.0.1:00888/x','http://127.0.0.1:8888/x?q=1','https://127.0.0.1:8888/','http://127.0.0.1:8888/a/../b','http://user@127.0.0.1:8888/','http://127.0.0.2:8888/x','http://127.0.0.1:8888/x#frag']) expect(()=>syntheticTarget(s)).toThrow();
  const ctx={name:'testops',version:'test'};let out='';const io={stdout:(s:string)=>{out+=s;},stderr:(s:string)=>{out+=s;}};
  await runPlan([example,'--preview','--target','http://127.0.0.1:18888/app'],ctx,io);
  const digest=(JSON.parse(out) as {sha256:string}).sha256;out='';
  expect(await runPlan([example,'--target','http://127.0.0.1:18889/app','--approved-sha256',digest],ctx,io)).toBe(1);
  expect(out).toContain('approval-mismatch');
});
const live=process.env.TESTOPS_LIVE_PLAN==='1'?it:it.skip;
live('独立合成表单：命名角色、断言失败、拒绝重定向与未知标记，未触及旁路端点',async()=>{
  let otherRequests=0;let submissions=0;
  const server=createServer((req,res)=>{
    if(req.url==='/other'){otherRequests++;res.writeHead(204).end();return;}
    if(req.url==='/redirect'){res.writeHead(302,{location:'/other'}).end();return;}
    res.writeHead(200,{'x-testops-synthetic':'form-v1','content-type':'text/html'});
    if(req.url==='/unexpected'){res.end(markup('Ready').replace('</html>','<img src="/other"></html>'));return;}
    if(req.method==='POST'){
      let body='';req.on('data',(b:Buffer)=>{body+=b.toString();});req.once('end',()=>{submissions++;res.end(markup(body==='value=AAA'?'Saved':'Required'));});return;
    }
    res.end(markup('Ready'));
  });
  await new Promise<void>((ok,bad)=>{server.once('error',bad);server.listen(0,'127.0.0.1',ok);});
  try{
    const addr=server.address();if(!addr||typeof addr==='string')throw Error('fixture');
    const base='http://127.0.0.1:'+addr.port;
    const plan=reviewPlan(bytes('Saved'),base+'/form');
    expect(await exercisePlan(plan.plan,plan.target)).toMatchObject({outcome:'passed',completed:3});
    expect(await exercisePlan(reviewPlan(bytes('Required')).plan,base+'/form')).toMatchObject({outcome:'failed',failedStep:3});
    for(const path of ['/redirect','/unexpected'])await expect(exercisePlan(plan.plan,base+path)).rejects.toThrow();
    expect(submissions).toBe(2);expect(otherRequests).toBe(0);
  }finally{server.closeAllConnections();await new Promise<void>(ok=>server.close(()=>ok()));}
},30000);
