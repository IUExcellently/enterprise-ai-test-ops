import { describe, expect, it } from 'vitest';
import { canonicalJson, contentDigest } from './digest.js';
import { createAssetId, createUlidGenerator, isValidAssetId } from './ids.js';
import { parseAssetBytes } from './parse.js';
import { loadValidEntries, readDoc } from './__fixtures__/helpers.js';

const ULID_ID = /^exe-[0-9a-hjkmnp-tv-z]{26}$/;

describe('资产 ID：生成式 ID', () => {
  it('连续生成 1000 个：格式正确、互不相同、字符串排序与生成顺序一致', () => {
    const ids = Array.from({ length: 1000 }, () => createAssetId('ExecutionRecord'));
    for (const id of ids) expect(id).toMatch(ULID_ID);
    expect(new Set(ids).size).toBe(1000);
    expect([...ids].sort()).toEqual(ids);
  });

  it('同一毫秒与时钟回拨时仍严格递增', () => {
    let now = 1_765_000_000_000;
    const gen = createUlidGenerator({ now: () => now, random: (b) => b.fill(7) });
    const a = gen();
    const b = gen();
    now -= 5000;
    const c = gen();
    expect(a < b && b < c).toBe(true);
    expect(a.slice(0, 10)).toBe(c.slice(0, 10));
  });

  it('同一毫秒内随机部分耗尽时报错而不是产生重复 ID', () => {
    const gen = createUlidGenerator({ now: () => 1, random: (b) => b.fill(31) });
    gen();
    expect(() => gen()).toThrow(RangeError);
  });

  it('时间戳部分按毫秒编码，可按时间排序', () => {
    const gen = (t: number) => createUlidGenerator({ now: () => t, random: (b) => b.fill(0) })();
    expect(gen(0)).toBe('0'.repeat(26));
    expect(gen(1) < gen(2)).toBe(true);
    expect(gen(2 ** 48 - 1).slice(0, 10)).toBe('7zzzzzzzzz');
  });

  it('规范类资产不自动生成 ID', () => {
    expect(() => createAssetId('TestCase')).toThrow(/由使用者命名/);
  });

  it('ID 规则自检与 Schema 一致', () => {
    expect(isValidAssetId('TestCase', 'tc-login-001')).toBe(true);
    expect(isValidAssetId('TestCase', 'tc-Login')).toBe(false);
    expect(isValidAssetId('TestCase', 'req-login')).toBe(false);
    expect(isValidAssetId('TestRun', 'run-01jf3k8z9q4w7m2n5p6r8t0v1x')).toBe(true);
    expect(isValidAssetId('TestRun', 'run-01jf3k8z9q4w7m2n5p6r8t0v1u')).toBe(false);
  });
});

describe('内容摘要', () => {
  const entries = loadValidEntries();
  const tc = () => readDoc(entries, 'test-cases/tc-login-001.yaml');

  it('只改审核状态，摘要不变', () => {
    const before = tc();
    const after = tc();
    after.review = { status: 'approved', approval: { by: { type: 'human', id: 'bob' }, at: '2026-12-09T10:00:00Z', scope: 'single' } };
    expect(contentDigest(after)).toBe(contentDigest(before));
    after.title = '改了标题';
    expect(contentDigest(after)).not.toBe(contentDigest(before));
  });

  it('YAML 与 JSON 书写的同一内容摘要相同，与键顺序无关', () => {
    const yamlEntry = entries.find((e) => e.path === 'test-cases/tc-login-001.yaml');
    if (!yamlEntry) throw new Error('样例缺失');
    const fromYaml = parseAssetBytes(yamlEntry.bytes, 'a.yaml', 'yaml');
    const shuffled = Object.fromEntries(Object.entries(tc()).reverse());
    const fromJson = parseAssetBytes(new TextEncoder().encode(JSON.stringify(shuffled)), 'a.json', 'json');
    if (!fromYaml.ok || !fromJson.ok) throw new Error('解析失败');
    const digest = contentDigest(fromYaml.value as Record<string, unknown>);
    expect(contentDigest(fromJson.value as Record<string, unknown>)).toBe(digest);
    expect(digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('规范化 JSON 的键按码元排序、无空白', () => {
    expect(canonicalJson({ b: 1, a: [true, 'x', { d: null, c: 2 }] })).toBe('{"a":[true,"x",{"c":2,"d":null}],"b":1}');
  });
});
