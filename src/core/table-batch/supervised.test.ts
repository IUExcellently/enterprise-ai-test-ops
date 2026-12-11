import { expect,it,vi } from 'vitest';
import { createTableBatch,reserveTableCase,type TableCheckpoint } from './index.js';
import { superviseTableBatch } from './supervised.js';

const p={reviewDigest:'sha256:'+'d'.repeat(64),maxCases:3,maxUnits:3,cases:[
  {id:'sheet-a',dependsOn:[],units:1},{id:'sheet-b',dependsOn:['sheet-a'],units:1},{id:'sheet-c',dependsOn:[],units:1},
]};
it('先持久化每项预留，业务错单不执行依赖行但继续无关工作表',async()=>{
  let persisted:TableCheckpoint=createTableBatch(p);
  const observe=vi.fn((id:string)=>{
    expect(persisted.entries.at(-1)).toEqual({id,outcome:'running'});
    return Promise.resolve(id==='sheet-a'?'failed' as const:'passed' as const);
  });
  const result=await superviseTableBatch(p,persisted,{
    persist:(before,next)=>{expect(before).toEqual(persisted);persisted=next;return Promise.resolve();},
    observeAuthorized:observe,
  });
  expect(observe.mock.calls.map(c=>c[0])).toEqual(['sheet-a','sheet-c']);
  expect(result.rows.map(r=>r.state)).toEqual(['failed','dependency-blocked','passed']);
});
it('预留写盘失败零执行；已登记但未完成的行只恢复为不可判定',async()=>{
  const observe=vi.fn();
  await expect(superviseTableBatch(p,createTableBatch(p),{persist:()=>Promise.reject(Error('无写租约')),observeAuthorized:observe})).rejects.toThrow();
  const stale=reserveTableCase(p,createTableBatch(p)).checkpoint;
  const persist=vi.fn(()=>Promise.resolve());
  const r=await superviseTableBatch(p,stale,{persist,observeAuthorized:observe});
  expect(r.rows.map(x=>x.state)).toEqual(['indeterminate','stopped','stopped']);
  expect(persist).toHaveBeenCalledTimes(1);expect(observe).not.toHaveBeenCalled();
});
it('中断后即使执行替身返回通过也不对账为通过',async()=>{
  const authorization=new AbortController();
  const result=await superviseTableBatch(p,createTableBatch(p),{
    persist:()=>Promise.resolve(),
    observeAuthorized:()=>{authorization.abort();return Promise.resolve('passed');},
  },authorization.signal);
  expect(result.interrupted).toBe(true);
  expect(result.rows[0]?.state).toBe('indeterminate');
});
