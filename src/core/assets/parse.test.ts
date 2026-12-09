import { describe, expect, it } from 'vitest';
import { LIMITS } from './limits.js';
import { parseAssetBytes } from './parse.js';
import { validateFile } from './__fixtures__/helpers.js';
import { textEntry } from './__fixtures__/helpers.js';

const enc = (s: string) => new TextEncoder().encode(s);
const codes = (text: string, format: 'yaml' | 'json' = 'yaml') => {
  const r = parseAssetBytes(enc(text), 'a.yaml', format);
  return r.ok ? [] : r.issues.map((i) => i.code);
};

describe('安全解析：资产文件的安全解析', () => {
  it('别名放大攻击被拒绝且不展开数据', () => {
    const laughs = ['a: &a [x, x, x, x, x, x, x, x, x]', 'b: &b [*a, *a, *a, *a, *a, *a, *a, *a, *a]', 'c: [*b, *b, *b, *b, *b, *b, *b, *b, *b]'].join('\n');
    const r = parseAssetBytes(enc(laughs), 'a.yaml', 'yaml');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues.map((i) => i.code)).toEqual(['parse-alias-forbidden']);
      expect(r.issues[0]?.line).toBe(1);
    }
  });

  it('单独的锚点也被拒绝', () => {
    expect(codes('a: &x 1\n')).toEqual(['parse-alias-forbidden']);
  });

  it('显式标签被拒绝', () => {
    expect(codes('a: !!js/function "function(){}"\n')).toEqual(['parse-tag-forbidden']);
    expect(codes('a: !custom 1\n')).toEqual(['parse-tag-forbidden']);
    expect(codes('a: !!str 1\n')).toEqual(['parse-tag-forbidden']);
  });

  it('合并键被拒绝', () => {
    expect(codes('base: {k: 1}\nb:\n  <<: {k: 2}\n')).toEqual(['parse-merge-key-forbidden']);
  });

  it('YAML 与 JSON 的重复键都被拒绝，而不是取其中一个值', () => {
    expect(codes('id: a\nid: b\n')).toEqual(['parse-duplicate-key']);
    expect(codes('{"id": "a", "id": "b"}', 'json')).toEqual(['parse-duplicate-key']);
  });

  it('任意层级的危险键被拒绝，且全局原型不受影响', () => {
    expect(codes('a:\n  b:\n    __proto__: {polluted: true}\n')).toEqual(['parse-dangerous-key']);
    expect(codes('{"a": {"__proto__": {"polluted": true}}}', 'json')).toEqual(['parse-dangerous-key']);
    expect(codes('constructor: 1\n')).toEqual(['parse-dangerous-key']);
    expect(codes('x: {prototype: 1}\n')).toEqual(['parse-dangerous-key']);
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('非字符串的复杂键被拒绝', () => {
    expect(codes('? [a, b]\n: 1\n')).toEqual(['parse-complex-key']);
  });

  it('多文档被拒绝', () => {
    expect(codes('a: 1\n---\nb: 2\n')).toEqual(['parse-multiple-documents']);
  });

  it('非 UTF-8 编码被拒绝，开头的 BOM 被接受', () => {
    const r = parseAssetBytes(new Uint8Array([0x61, 0x3a, 0x20, 0xff, 0xfe, 0x0a]), 'a.yaml', 'yaml');
    expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(['parse-encoding']);
    const bom = parseAssetBytes(new Uint8Array([0xef, 0xbb, 0xbf, ...enc('a: 1\n')]), 'a.yaml', 'yaml');
    expect(bom.ok && bom.value).toEqual({ a: 1 });
  });

  it('语法错误只报告位置与类型，不回显源文本', () => {
    const secret = 'sk-live-0123456789abcdef';
    const r = parseAssetBytes(enc(`token: [${secret},\n`), 'a.yaml', 'yaml');
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.issues[0]?.code).toBe('parse-syntax');
      expect(JSON.stringify(r.issues)).not.toContain(secret);
    }
    const j = parseAssetBytes(enc(`{"token": "${secret}",}`), 'a.json', 'json');
    expect(j.ok ? '' : JSON.stringify(j.issues)).not.toContain(secret);
  });

  it('字段校验失败时报告中不包含字段的值', () => {
    const secret = 'Passw0rd-Do-Not-Leak';
    const report = validateFile(textEntry('req-x.yaml', `schemaVersion: 1\nkind: Requirement\nid: req-x\nversion: 1\ntitle: t\npriority: ${secret}\n`));
    expect(report.ok).toBe(false);
    expect(JSON.stringify(report)).not.toContain(secret);
  });

  it('YAML 1.2 core schema 不把 yes 与日期转换成其他类型', () => {
    const r = parseAssetBytes(enc('a: yes\nb: 2026-12-09\nc: on\n'), 'a.yaml', 'yaml');
    expect(r.ok && r.value).toEqual({ a: 'yes', b: '2026-12-09', c: 'on' });
  });

  it('空文件报告没有文档', () => {
    expect(codes('')).toEqual(['parse-syntax']);
    expect(codes('# 只有注释\n')).toEqual(['parse-syntax']);
  });
});

describe('安全解析：资源上限', () => {
  it('过深嵌套被拒绝（100 层）', () => {
    expect(codes(`${'['.repeat(100)}${']'.repeat(100)}`)).toEqual(['limit-depth']);
    expect(codes(`a: ${'{b: '.repeat(100)}1${'}'.repeat(100)}`)).toEqual(['limit-depth']);
  });

  it('上限以内的嵌套可以解析', () => {
    const n = LIMITS.maxNestingDepth;
    const r = parseAssetBytes(enc(`${'['.repeat(n)}${']'.repeat(n)}`), 'a.yaml', 'yaml');
    expect(r.ok).toBe(true);
  });

  it('十万层嵌套不会耗尽调用栈', () => {
    expect(codes(`${'['.repeat(100_000)}${']'.repeat(100_000)}`)).toEqual(['limit-depth']);
  });

  it('超过大小上限的内容不解析', () => {
    const big = new Uint8Array(LIMITS.maxFileBytes + 1).fill(0x61);
    const r = parseAssetBytes(big, 'a.yaml', 'yaml');
    expect(r.ok ? [] : r.issues.map((i) => i.code)).toEqual(['limit-file-size']);
  });
});
