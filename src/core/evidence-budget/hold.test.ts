import { describe, expect, it } from 'vitest';
import { HOLD_MAX_BYTES, makeHoldRecord, parseHoldRecord } from './hold.js';

const runId = 'run-' + '0'.repeat(26);
const startedAt = '2026-12-10T00:00:00Z';
const a = { id: 'ev-' + '0'.repeat(26), digest: 'sha256:' + '0'.repeat(64), size: 11 };
const b = { ...a, id: 'ev-' + '1'.repeat(26) };
const binding = { runId, startedAt, finishedAt: null, items: [a, b] };
const record = () => makeHoldRecord(binding, 'audit');

describe('运行保留锁', () => {
  it('只保存版本、运行、摘要及受限原因；顺序变化不影响指纹', () => {
    const r = record();
    expect(r.snapshotDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(r).toEqual({ version: 1, runId, snapshotDigest: r.snapshotDigest, reason: 'audit' });
    expect(parseHoldRecord(Buffer.from(JSON.stringify(r)))).toEqual(r);
    expect(makeHoldRecord({ ...binding, items: [b, a] }, 'investigation').snapshotDigest).toBe(r.snapshotDigest);
  });
  it('所有快照绑定事实都影响指纹', () => {
    for (const patch of [{ runId: 'run-' + '1'.repeat(26) }, { startedAt: '2026-12-11T00:00:00Z' },
      { finishedAt: startedAt }, { items: [a] }, { items: [a, { ...b, size: 12 }] },
      { items: [a, { ...b, digest: 'sha256:' + 'f'.repeat(64) }] }, { items: [a, { ...b, id: 'ev-' + '2'.repeat(26) }] }]) {
      expect(makeHoldRecord({ ...binding, ...patch }, 'audit').snapshotDigest).not.toBe(record().snapshotDigest);
    }
  });
  it('拒绝歧义或损坏的绑定', () => {
    for (const items of [[a, a], [{ ...a, id: 'ev-../bad' }], [{ ...a, digest: 'bad' }], [{ ...a, size: -1 }]]) {
      expect(() => makeHoldRecord({ ...binding, items }, 'triage')).toThrow();
    }
  });
  it('严格拒绝重复、额外、缺失或非法字段及超限输入', () => {
    const r = record();
    for (const v of [{ ...r, version: 2 }, { ...r, reason: 'free' }, { ...r, runId: '../elsewhere' }, { ...r, snapshotDigest: 'bad' },
      { ...r, reason: undefined }, { ...r, actor: 'user' }, []]) {
      expect(() => parseHoldRecord(Buffer.from(JSON.stringify(v)))).toThrow();
    }
    expect(() => parseHoldRecord(Buffer.from(JSON.stringify(r).replace('{', '{"version":1,')))).toThrow();
    expect(() => parseHoldRecord(Buffer.from(JSON.stringify(r).padEnd(HOLD_MAX_BYTES + 1)))).toThrow();
  });
});
