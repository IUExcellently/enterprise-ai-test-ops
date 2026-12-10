import { expect,it } from 'vitest';
import { fileURLToPath } from 'node:url';
import { runPlan } from './plan.js';
import { reviewPlan } from '../../core/generation/plan.js';
import { exercisePlan } from '../../adapters/playwright/functional-plan.js';
const example=fileURLToPath(new URL('../../../openspec/changes/add-ai-case-generation-and-traceability/plan-example.json',import.meta.url));
const read=(steps:unknown)=>reviewPlan(Buffer.from(JSON.stringify({planVersion:1,fixture:'profile-v1',steps})));
const run=async(args:string[])=>{let out='';const code=await runPlan(args,{name:'testops',version:'test'},{stdout:s=>{out+=s;},stderr:s=>{out+=s;}});return {code,out};};
it('预览包含完整计划；执行必须有匹配摘要',async()=>{
  expect((await run([example])).code).toBe(2);
  expect((await run([example,'--preview'])).out).toContain('expect-value');
  expect((await run([example,'--approved-sha256','incorrect'])).out).toContain('approval-mismatch');
});
it('无断言、越界、外部目标及未知动作均拒绝',()=>{
  for(const steps of [[],[{op:'click',role:'button'}],[{op:'expect-value',role:'textbox',length:17}],[{op:'expect-text',role:'status',text:'Saved',url:'https://outside.invalid'}],[{op:'script',value:'ignored'}]])expect(()=>read(steps)).toThrow();
  const a=read([{op:'expect-text',role:'status',text:'Ready'}]);const b=read([{op:'expect-text',role:'status',text:'Saved'}]);
  expect(a.sha256).not.toBe(b.sha256);
});
const live=process.env.TESTOPS_LIVE_PLAN==='1'?it:it.skip;
live('真实 Chromium 测试空值、上界、超界、失败断言和审批执行',async()=>{
  const preview=await run([example,'--preview','--json']);
  const digest=(JSON.parse(preview.out) as {sha256:string}).sha256;
  expect((await run([example,'--approved-sha256',digest,'--json'])).out).toContain('"outcome":"passed"');
  const good=read([{op:'click',role:'button'},{op:'expect-text',role:'status',text:'Required'},{op:'fill',role:'textbox',length:9},{op:'expect-value',role:'textbox',length:8}]);
  expect(await exercisePlan(good.plan)).toMatchObject({outcome:'passed',completed:4});
  expect(await exercisePlan(read([{op:'expect-text',role:'status',text:'Saved'}]).plan)).toMatchObject({outcome:'failed',failedStep:1});
},30000);
