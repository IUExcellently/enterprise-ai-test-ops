import { describe, expect, it } from 'vitest';

import { isSupportedNodeVersion, MIN_NODE_VERSION, parseVersion } from './node-version.js';

describe('node 版本检查', () => {
  it('解析带 v 前缀和预发布后缀的版本', () => {
    expect(parseVersion('v22.12.0')).toEqual([22, 12, 0]);
    expect(parseVersion('24.0.0-nightly2026')).toEqual([24, 0, 0]);
  });

  it('低于最低版本时不支持', () => {
    expect(isSupportedNodeVersion('20.19.0')).toBe(false);
    expect(isSupportedNodeVersion('22.11.9')).toBe(false);
  });

  it('等于最低版本时支持', () => {
    expect(isSupportedNodeVersion(MIN_NODE_VERSION)).toBe(true);
  });

  it('高于最低版本时支持', () => {
    expect(isSupportedNodeVersion('22.18.0')).toBe(true);
    expect(isSupportedNodeVersion('24.1.0')).toBe(true);
  });

  it('最低版本与 package.json engines 一致', async () => {
    const { readFile } = await import('node:fs/promises');
    const pkg = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as {
      engines: { node: string };
    };
    expect(pkg.engines.node).toBe(`>=${MIN_NODE_VERSION}`);
  });
});
