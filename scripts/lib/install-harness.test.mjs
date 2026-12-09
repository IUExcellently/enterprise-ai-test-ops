// @ts-check
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { diffSnapshots, findCachedPackages, isolatedEnv, isolatedNpmArgs, UNREACHABLE_REGISTRY } from './install-harness.mjs';

/** @type {string} */
let tmp;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'aitestops-harness-'));
});
afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

describe('安装验证工具', () => {
  it('快照比较能发现新增、删除和修改', () => {
    const before = new Map([
      ['a', '1'],
      ['b', '2'],
    ]);
    const after = new Map([
      ['a', '1'],
      ['b', '3'],
      ['c', '4'],
    ]);
    expect(diffSnapshots(before, after)).toEqual(['b', 'c']);
    expect(diffSnapshots(before, new Map(before))).toEqual([]);
  });

  it('能从 npm 缓存索引中识别下载过的包', () => {
    const dir = join(tmp, '_cacache', 'index-v5', 'ab');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'x'), '{"key":"make-fetch-happen:request-cache:https://registry.npmjs.org/typescript/-/typescript-6.0.3.tgz"}');
    expect(findCachedPackages(tmp, ['typescript', 'vitest'])).toEqual(['typescript']);
    expect(findCachedPackages(join(tmp, 'empty'), ['typescript'])).toEqual([]);
  });

  it('npm 参数把 registry 指向不可达地址并关闭重试', () => {
    const args = isolatedNpmArgs('/p', '/c');
    expect(args).toEqual(expect.arrayContaining(['--prefix', '/p', '--cache', '/c', '--registry', UNREACHABLE_REGISTRY, '--fetch-retries', '0']));
  });

  it('非 Windows 下 PATH 被最小化', () => {
    const { env, minimalPath } = isolatedEnv();
    if (process.platform !== 'win32') {
      expect(minimalPath).toBe(true);
      expect(env['PATH']).toContain('/usr/bin');
    }
  });
});
