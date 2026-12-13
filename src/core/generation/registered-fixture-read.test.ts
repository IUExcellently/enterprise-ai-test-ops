import { expect, it } from 'vitest';
import { runRegisteredFixtureRead, type RegisteredFixtureRow } from './registered-fixture-read.js';
import type { RegisteredReadOperation, ReadWorkflow } from './bound-read-workflow.js';

const catalog: RegisteredReadOperation[] = [
  {id:'course-list',input:null,fields:{'/first/id':{values:['c1','c2']}}},
  {id:'course-detail',input:{values:['c1','c2']},fields:{'/available':{values:[true,false]}}},
];
const rows: RegisteredFixtureRow[] = [
  {operation:'course-list',argument:null,status:200,values:{'/first/id':'c2'}},
  {operation:'course-detail',argument:'c1',status:200,values:{'/available':false}},
  {operation:'course-detail',argument:'c2',status:200,values:{'/available':true}},
];
const plan: ReadWorkflow = {id:'courses',steps:[
  {id:'list',operation:'course-list',needs:[],argument:null,expectStatus:200,assertions:[{pointer:'/first/id',equals:'c2'}]},
  {id:'detail',operation:'course-detail',needs:['list'],argument:{from:'list',pointer:'/first/id'},expectStatus:200,assertions:[{pointer:'/available',equals:true}]},
]};
it('用前置响应选择正确数据行，保持故障和未执行结果不同',async()=>{
  const run = (r:RegisteredFixtureRow[])=>runRegisteredFixtureRead(plan,catalog,r);
  expect((await run(rows)).results.map(s=>s.status)).toEqual(['Passed','Passed']);
  expect((await run(rows.map((r,i)=>i===2?{...r,status:409}:r))).results.map(s=>s.status)).toEqual(['Passed','Failed']);
  const blocked=await run(rows.map((r,i)=>i===0?{...r,status:404}:r));
  expect(blocked.requests).toBe(1);
  expect(blocked.results.map(s=>s.status)).toEqual(['Failed','Blocked']);
});
it('拒绝不完整、重复、额外字段及错类型的登记行',async()=>{
  for(const bad of [rows.slice(0,2),[...rows,rows[0]!],
    rows.map((r,i)=>i===2?{...r,values:{'/available':'true'}}:r),
    rows.map((r,i)=>i===2?{...r,values:{'/available':true,'/unused':1}}:r),
    rows.map((r,i)=>i===2?{...r,method:'POST'}:r)]) {
    await expect(runRegisteredFixtureRead(plan,catalog,bad)).rejects.toThrow();
  }
});
