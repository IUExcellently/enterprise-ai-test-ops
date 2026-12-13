import { expect, test } from 'vitest';
import { buildSemanticSnapshotDraft as draft } from './semantic-snapshot-draft.js';
const sample=(surface:string,phase:string,trigger:string)=>({surface,phase,trigger});
const bytes=(samples:unknown[])=>Buffer.from(JSON.stringify({version:1,kind:'synthetic-surface-sequence',samples}));
test('区分加载、终态和待人工判定，不推断预期',()=>{
  const b=bytes([sample('page','ready','initial'),sample('drawer','loading','open'),sample('drawer','empty','observe'),sample('tab','loading','switch')]);
  const result=draft(b);
  expect(result).toEqual(draft(b));
  expect(result.cases.map(c=>[c.start,c.end,c.observed,c.expected])).toEqual([[0,0,'ready','unknown'],[1,2,'empty','unknown']]);
  expect(result.manual).toEqual([{at:3,reason:'unresolved-state'}]);
  expect(result.readyForFormalExecution).toBe(false);
});
test('失败观测保留，来源字节独立绑定',()=>{
  const b=bytes([sample('table','error','initial')]);
  expect(draft(b).cases[0]?.observed).toBe('error');
  expect(draft(b).sourceSha256).not.toBe(draft(Buffer.concat([b,Buffer.from(' ')])).sourceSha256);
});
test('拒绝额外字段、未锚定切换及非观察操作',()=>{
  for(const samples of [[{...sample('page','ready','initial'),url:'x'}],
    [sample('dialog','ready','initial'),sample('drawer','ready','observe')],
    [sample('form','ready','initial'),sample('form','ready','submit')],[]]){
    expect(()=>draft(bytes(samples))).toThrow();
  }
});
