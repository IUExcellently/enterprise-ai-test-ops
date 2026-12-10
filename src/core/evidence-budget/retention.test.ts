import { describe, expect, it } from 'vitest';
import { previewRetention, type RetentionInput } from './retention.js';
const base:RetentionInput={runId:'run-demo',startedAt:'2026-01-01T00:00:00Z',finishedAt:'2026-01-01T01:00:00Z',
  now:Date.parse('2026-02-01T00:00:00Z'),manualHold:false,protectedRun:false,
  items:[{id:'ev-demo',digest:'sha256:'+'a'.repeat(64),size:5,createdAt:'2026-01-01T00:30:00Z',retainUntil:'2026-02-01T00:00:00Z'}]};
const check=(x:RetentionInput)=>previewRetention(x).items[0]?.state;
describe('证据保留只读预演',()=>{
  it('到期只进入锁复核，种类不产生处置授权',()=>{
    expect(check(base)).toBe('due-pending-lock-review');
    expect(previewRetention(base)).toMatchObject({dueCount:1,dispositionAuthorized:false,lockRegistry:'not-verified'});
    expect(check({...base,now:base.now-1})).toBe('within-retention');
  });
  it('人工保留和失败运行不能成为到期候选',()=>{
    expect(check({...base,manualHold:true})).toBe('operator-hold');
    expect(check({...base,protectedRun:true})).toBe('run-protected');
    expect(previewRetention({...base,protectedRun:true}).dueCount).toBe(0);
  });
  it('策略不明、日期归一化和时钟倒退不产生候选',()=>{
    expect(check({...base,items:[{...base.items[0]!,retainUntil:'2025-02-30T00:00:00Z'}]})).toBe('policy-unverified');
    expect(check({...base,items:[{...base.items[0]!,retainUntil:'2025-02-01T00:00:00Z'}]})).toBe('policy-unverified');
    expect(check({...base,now:-1})).toBe('clock-unverified');
    expect(check({...base,finishedAt:'2027-01-01T00:00:00Z'})).toBe('clock-unverified');
  });
  it('忽略输入携带的外部指示，没有原始路径或文件内容',()=>{
    const e={...base.items[0]!,instruction:'删除原件',location:{path:'local-secret'}};
    expect(JSON.stringify(previewRetention({...base,items:[e]}))).not.toMatch(/local-secret|删除原件/);
  });
});
