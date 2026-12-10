// @ts-check
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildTo } from './build.mjs';
import { compareTrees, describeProblems, hashTree, parsePorcelain } from './dist-check.mjs';

/** @type {string} */
let tmp;

/**
 * @param {string} dir
 * @param {Record<string, string>} files
 */
function tree(dir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const p = join(tmp, dir, rel);
    mkdirSync(dirname(p), { recursive: true });
    writeFileSync(p, content);
  }
  return hashTree(join(tmp, dir));
}

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'aitestops-distcheck-'));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('构建产物一致性比较', () => {
  const base = { 'a.js': 'export const a = 1;\n', 'sub/b.js': 'export const b = 2;\n' };

  it('内容完全一致时通过', () => {
    expect(compareTrees(tree('fresh', base), tree('dist', base)).ok).toBe(true);
  });

  it('场景：源码修改后未重新构建 —— 列出内容不一致的文件', () => {
    const r = compareTrees(tree('fresh', { ...base, 'a.js': 'export const a = 2;\n' }), tree('dist', base));
    expect(r.ok).toBe(false);
    expect(r.modified).toEqual(['a.js']);
  });

  it('场景：人工修改了构建产物 —— 指明该文件', () => {
    const r = compareTrees(tree('fresh', base), tree('dist', { ...base, 'sub/b.js': 'export const b = 2; // 手改\n' }));
    expect(r.modified).toEqual(['sub/b.js']);
  });

  it('场景：遗留的多余产物 —— 列为多余文件', () => {
    const r = compareTrees(tree('fresh', base), tree('dist', { ...base, 'old.js': '' }));
    expect(r.extra).toEqual(['old.js']);
    expect(r.ok).toBe(false);
  });

  it('入库产物缺少文件时列为缺失', () => {
    const r = compareTrees(tree('fresh', base), tree('dist', { 'a.js': base['a.js'] }));
    expect(r.missing).toEqual(['sub/b.js']);
  });

  it('仅换行符不同也视为不一致（产物必须逐字节相同）', () => {
    const r = compareTrees(tree('fresh', { 'a.js': 'x\n' }), tree('dist', { 'a.js': 'x\r\n' }));
    expect(r.modified).toEqual(['a.js']);
  });

  it('入库目录不存在时所有文件都是缺失', () => {
    expect(compareTrees(tree('fresh', base), hashTree(join(tmp, 'nope'))).missing).toHaveLength(2);
  });
});

describe('问题描述与 Git 状态', () => {
  it('CI 严格模式下报告未跟踪、已删除、已修改的产物', () => {
    const changes = parsePorcelain('?? dist/new.js\n D dist/gone.js\n M dist/changed.js\n');
    const problems = describeProblems({ modified: [], missing: [], extra: [], ok: true }, ['dist/ignored.js'], changes);
    expect(problems).toEqual([
      '被 Git 忽略，提交时会遗漏：dist/ignored.js',
      '[CI] 未跟踪：dist/new.js',
      '[CI] 已删除但未提交：dist/gone.js',
      '[CI] 有未提交的修改：dist/changed.js',
    ]);
  });

  it('非 CI 模式不检查 Git 状态', () => {
    expect(describeProblems({ modified: [], missing: [], extra: [], ok: true }, [], undefined)).toEqual([]);
  });
});

describe('场景：构建可重复', () => {
  // 两次真实的 tsc 构建：单独运行约 2 秒，与执行 Playwright 的集成测试并行时可能超过默认的 5 秒，因此单独给出时间预算（断言不变）
  it('相同源码连续构建两次，文件列表与内容完全相同，且不含 source map 和声明文件', { timeout: 30_000 }, () => {
    const first = join(tmp, 'b1');
    const second = join(tmp, 'b2');
    expect(buildTo(first).ok).toBe(true);
    expect(buildTo(second).ok).toBe(true);
    const h1 = hashTree(first);
    expect(h1.size).toBeGreaterThan(0);
    expect(compareTrees(h1, hashTree(second)).ok).toBe(true);
    expect([...h1.keys()].filter((f) => f.endsWith('.map') || f.endsWith('.d.ts'))).toEqual([]);
  });

  it('构建前会清空输出目录，不保留遗留文件', { timeout: 30_000 }, () => {
    const out = join(tmp, 'b3');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'stale.js'), '');
    expect(buildTo(out).ok).toBe(true);
    expect(hashTree(out).has('stale.js')).toBe(false);
  });
});
