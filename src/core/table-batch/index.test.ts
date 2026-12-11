import {describe,it,expect} from 'vitest';
import {createTableBatch,reserveTableCase,finishTableCase,recoverTableBatch,inspectTableBatch,type TableCheckpoint} from './index.js';
const p={reviewDigest:'sha256:'+'a'.repeat(64),maxUnits:4,maxCases:4,cases:[
  {id:'a',dependsOn:[],units:1},{id:'b',dependsOn:['a'],units:1},
  {id:'c',dependsOn:['b'],units:1},{id:'d',dependsOn:[],units:1}]};
const first=()=>reserveTableCase(p,createTableBatch(p)).checkpoint;
describe('离线表格用例串行编排',()=>{
  it('失败只阻断依赖链，允许独立行继续',()=>{
    const s=finishTableCase(p,first(),'a','failed');
    expect(inspectTableBatch(p,s).map(x=>x.state)).toEqual(['failed','dependency-blocked','dependency-blocked','pending']);
    expect(reserveTableCase(p,s).id).toBe('d');
  });
  it('中断后不重放，明确停止且可重复恢复',()=>{
    const s=first();expect(reserveTableCase(p,s).id).toBeNull();
    const r=recoverTableBatch(p,JSON.parse(JSON.stringify(s)) as TableCheckpoint);
    expect(r.entries[0]?.outcome).toBe('indeterminate');
    expect(recoverTableBatch(p,r)).toEqual(r);expect(reserveTableCase(p,r).id).toBeNull();
  });
  it('完整结果的检查点恢复后只预留下一条，安全停止后不再分配',()=>{
    const s=finishTableCase(p,first(),'a','passed');
    const next=reserveTableCase(p,recoverTableBatch(p,s));
    expect(next.id).toBe('b');
    expect(reserveTableCase(p,finishTableCase(p,next.checkpoint,'b','safety-stop')).id).toBeNull();
  });
  it.each([{maxUnits:1},{maxCases:1}])('预留时计费，预算不足不跳过或伪造通过',budget=>{
    const limit={...p,...budget};
    const s=finishTableCase(limit,reserveTableCase(limit,createTableBatch(limit)).checkpoint,'a','passed');
    expect(inspectTableBatch(limit,s)[1]?.state).toBe('budget-blocked');
    expect(reserveTableCase(limit,s).id).toBeNull();
  });
  it('拒绝错材料、错顺序、重复登记及非法依赖',()=>{
    const s=first();
    expect(()=>recoverTableBatch({...p,maxCases:3},s)).toThrow();
    expect(()=>recoverTableBatch(p,{...s,entries:[{id:'d',outcome:'passed'}]})).toThrow();
    expect(()=>finishTableCase(p,finishTableCase(p,s,'a','passed'),'a','failed')).toThrow();
    expect(()=>createTableBatch({...p,cases:[{id:'a',dependsOn:['a'],units:1}]})).toThrow();
  });
});
