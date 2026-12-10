import { describe, expect, it } from 'vitest';
import { evidenceAdmission, evidenceInventory } from './index.js';

describe('证据逻辑容量只读盘点', () => {
  const MiB = 1024 * 1024;
  it('单件等于、超过阈值及未知类型独立计数，不丢弃字节', () => {
    const r = evidenceInventory([{type:'screenshot',size:8*MiB},{type:'log',size:2*MiB+1},{type:'other',size:11}]);
    expect(r).toMatchObject({count:3,logicalBytes:String(10*MiB+12),itemsAtLimit:1,itemsOverLimit:1,unclassifiedItems:1,runStatus:'below'});
  });
  it('运行总阈值区分等于和超额，累计超出安全整数也不会舍入', () => {
    expect(evidenceInventory(Array.from({length:4},()=>({type:'video',size:128*MiB}))).runStatus).toBe('at-limit');
    const r = evidenceInventory([{type:'video',size:Number.MAX_SAFE_INTEGER},{type:'trace',size:2}]);
    expect(r).toMatchObject({runStatus:'over',logicalBytes:'9007199254740993'});
  });
  it('空记录和无效大小不等于已确认安全；已知超额不因未知消失', () => {
    expect(evidenceInventory([]).runStatus).toBe('unknown');
    for (const size of [NaN, -1, .5, Number.MAX_SAFE_INTEGER+1])
      expect(evidenceInventory([{type:'log',size}])).toMatchObject({runStatus:'unknown',logicalBytes:null,invalidSizes:1});
    expect(evidenceInventory([{type:'trace',size:513*MiB},{type:'log',size:NaN}]))
      .toMatchObject({runStatus:'over',logicalBytes:null,itemsOverLimit:1});
  });
});

it('入库预算核对单件、通用附件、运行边界和不明大小', () => {
  const m = 1024 * 1024;
  expect(evidenceAdmission('log', 2*m, 510*m)).toBeUndefined();
  expect(evidenceAdmission('log', 2*m+1, 0)).toContain('单件');
  expect(evidenceAdmission('other', 5*m+1, 0)).toContain('单件');
  expect(evidenceAdmission('log', 1, 512*m)).toContain('累计');
  expect(evidenceAdmission('log', NaN, 0)).toContain('无法核实');
});
