// @ts-check
import { describe, expect, it } from 'vitest';

import {
  evaluateLicenses,
  evaluatePackage,
  flattenNpmTree,
  matchesVersionRange,
  normalizeLicenseField,
} from './licenses.mjs';

/** @type {import('./licenses.mjs').LicensePolicy} */
const policy = {
  allow: ['MIT', 'ISC', 'Apache-2.0', 'BSD-3-Clause'],
  conditional: { 'MPL-2.0': '仅以依赖方式使用，不修改其源文件' },
  deny: ['GPL', 'AGPL', 'LGPL', 'SSPL'],
  exceptions: [],
};

/**
 * @param {string} name
 * @param {string | undefined} license
 * @param {string} [version]
 */
const pkg = (name, license, version = '1.0.0') => ({ name, version, license, via: ['a@1.0.0', `${name}@${version}`] });

describe('许可证检查', () => {
  it('允许清单中的许可证通过', () => {
    expect(evaluatePackage(pkg('a', 'MIT'), policy).verdict).toBe('allowed');
  });

  it('场景：引入 GPL 依赖 —— 失败并保留包名、版本和引入路径', () => {
    const r = evaluateLicenses([pkg('bad', 'GPL-3.0')], policy);
    expect(r.ok).toBe(false);
    expect(r.failures[0]?.verdict).toBe('denied');
    expect(r.failures[0]?.pkg).toMatchObject({ name: 'bad', version: '1.0.0', via: ['a@1.0.0', 'bad@1.0.0'] });
  });

  it('AGPL、LGPL、SSPL 同样被拒绝', () => {
    for (const l of ['AGPL-3.0-only', 'LGPL-2.1', 'SSPL-1.0']) {
      expect(evaluatePackage(pkg('x', l), policy).verdict).toBe('denied');
    }
  });

  it('场景：许可证缺失 —— 标为许可证未知', () => {
    const r = evaluateLicenses([pkg('nolicense', undefined)], policy);
    expect(r.ok).toBe(false);
    expect(r.failures[0]?.verdict).toBe('unknown');
    expect(r.failures[0]?.detail).toContain('许可证未知');
  });

  it('MPL-2.0 未登记例外时不通过', () => {
    expect(evaluatePackage(pkg('axe-core', 'MPL-2.0', '4.14.1'), policy).verdict).toBe('conditional');
  });

  it('场景：已登记的例外 —— 通过并标注为例外', () => {
    const p = {
      ...policy,
      exceptions: [
        {
          package: 'axe-core',
          versionRange: '4.*',
          license: 'MPL-2.0',
          reason: '仅以依赖方式使用，不修改其源文件',
          approvedBy: 'maintainer',
        },
      ],
    };
    const r = evaluateLicenses([pkg('axe-core', 'MPL-2.0', '4.14.1')], p);
    expect(r.ok).toBe(true);
    expect(r.findings[0]?.verdict).toBe('exception');
  });

  it('例外缺少批准人时无效', () => {
    const p = {
      ...policy,
      exceptions: [{ package: 'axe-core', versionRange: '*', license: 'MPL-2.0', reason: 'x', approvedBy: '' }],
    };
    expect(evaluatePackage(pkg('axe-core', 'MPL-2.0'), p).verdict).toBe('conditional');
  });

  it('例外版本范围不匹配时无效', () => {
    const p = {
      ...policy,
      exceptions: [{ package: 'axe-core', versionRange: '3.*', license: 'MPL-2.0', reason: 'x', approvedBy: 'm' }],
    };
    expect(evaluatePackage(pkg('axe-core', 'MPL-2.0', '4.0.0'), p).verdict).toBe('conditional');
  });

  it('OR 表达式中任一分支允许即通过', () => {
    expect(evaluatePackage(pkg('dual', '(MIT OR GPL-3.0)'), policy).verdict).toBe('allowed');
  });

  it('AND 表达式中含禁止许可证时拒绝', () => {
    expect(evaluatePackage(pkg('both', 'MIT AND GPL-2.0'), policy).verdict).toBe('denied');
  });

  it('混用 AND/OR 的复杂表达式不自动通过', () => {
    expect(evaluatePackage(pkg('c', 'GPL-3.0 AND (MIT OR Apache-2.0)'), policy).verdict).toBe('unlisted');
  });

  it('不在任何清单中的许可证不通过', () => {
    expect(evaluatePackage(pkg('w', 'WTFPL'), policy).verdict).toBe('unlisted');
  });

  it('按 name@version 去重', () => {
    const r = evaluateLicenses([pkg('a', 'MIT'), pkg('a', 'MIT')], policy);
    expect(r.findings).toHaveLength(1);
  });
});

describe('辅助函数', () => {
  it('版本范围匹配', () => {
    expect(matchesVersionRange('4.14.1', '*')).toBe(true);
    expect(matchesVersionRange('4.14.1', '4.14.1')).toBe(true);
    expect(matchesVersionRange('4.14.1', '4.*')).toBe(true);
    expect(matchesVersionRange('4.14.1', '4.13.*')).toBe(false);
  });

  it('兼容 license 字段的历史写法', () => {
    expect(normalizeLicenseField({ license: 'MIT' })).toBe('MIT');
    expect(normalizeLicenseField({ license: { type: 'ISC' } })).toBe('ISC');
    expect(normalizeLicenseField({ licenses: [{ type: 'MIT' }, { type: 'Apache-2.0' }] })).toBe('MIT OR Apache-2.0');
    expect(normalizeLicenseField({})).toBeUndefined();
  });

  it('展开 npm ls 依赖树并记录引入路径', () => {
    const tree = {
      name: 'root',
      dependencies: {
        a: { version: '1.0.0', license: 'MIT', dependencies: { b: { version: '2.0.0', license: 'GPL-3.0' } } },
      },
    };
    expect(flattenNpmTree(tree)).toEqual([
      { name: 'a', version: '1.0.0', license: 'MIT', via: ['a@1.0.0'] },
      { name: 'b', version: '2.0.0', license: 'GPL-3.0', via: ['a@1.0.0', 'b@2.0.0'] },
    ]);
  });
});
