// @ts-check
import { describe, expect, it } from 'vitest';

import { checkPackageManifest, collectEntryPoints, FORBIDDEN_SCRIPTS } from './package-check.mjs';

const base = () => ({
  name: 'ai-testops',
  bin: { testops: 'bin/testops.js' },
  exports: { './package.json': './package.json' },
  files: ['bin/', 'dist/'],
  scripts: { 'build:dist': 'node scripts/build.mjs', verify: 'node scripts/verify.mjs' },
});
const packed = ['bin/testops.js', 'package.json', 'dist/a.js'];
const existing = new Set(['bin/testops.js', 'package.json', 'dist/a.js', 'scripts/x.mjs']);
/** @param {Record<string, unknown>} manifest @param {string[]} [files] @param {Set<string>} [present] */
const check = (manifest, files = packed, present = existing) =>
  checkPackageManifest({ manifest, packedFiles: files, exists: (p) => present.has(p) });

describe('安装清单检查', () => {
  it('合规清单通过', () => {
    expect(check(base())).toEqual([]);
  });

  it('场景：误加 prepare 脚本 —— 失败并说明会触发开发依赖安装与构建', () => {
    const problems = check({ ...base(), scripts: { ...base().scripts, prepare: 'tsc' } });
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('"prepare"');
    expect(problems[0]).toContain('开发依赖');
  });

  it('每个会触发 Git 安装准备的脚本都被禁止（包括名为 build 的脚本）', () => {
    for (const s of FORBIDDEN_SCRIPTS) {
      expect(check({ ...base(), scripts: { [s]: 'x' } }).join('\n')).toContain(`"${s}"`);
    }
    expect(FORBIDDEN_SCRIPTS).toContain('build');
  });

  it('workspaces、binding.gyp、gypfile 被禁止', () => {
    expect(check({ ...base(), workspaces: ['a'] }).join('\n')).toContain('workspaces');
    expect(check(base(), packed, new Set([...existing, 'binding.gyp'])).join('\n')).toContain('binding.gyp');
    expect(check({ ...base(), gypfile: true }).join('\n')).toContain('gypfile');
  });

  it('场景：命令入口指向未发布的文件 —— 指明该入口', () => {
    expect(check({ ...base(), bin: { testops: 'scripts/x.mjs' } })[0]).toContain('bin.testops');
    expect(check({ ...base(), bin: { testops: 'bin/nope.js' } })[0]).toContain('不存在');
  });

  it('exports、main、types 入口同样受检查', () => {
    const problems = check({ ...base(), main: 'dist/missing.js', types: 'dist/a.d.ts', exports: { '.': { import: './scripts/x.mjs' } } });
    expect(problems.join('\n')).toContain('main');
    expect(problems.join('\n')).toContain('types');
    expect(problems.join('\n')).toContain('exports');
  });

  it('缺少 files 白名单或缺少 bin 时失败', () => {
    const { files: _f, ...noFiles } = base();
    expect(check(noFiles).join('\n')).toContain('files');
    const { bin: _b, ...noBin } = base();
    expect(check(noBin).join('\n')).toContain('bin');
  });

  it('运行时依赖禁止 Git、GitHub 简写、本地路径、URL 与 tarball', () => {
    const deps = {
      a: 'git+https://example.com/a.git',
      b: 'github:user/b',
      c: 'user/c#main',
      d: 'file:../d',
      e: 'https://example.com/e.tgz',
      f: 'link:../f',
    };
    const problems = check({ ...base(), dependencies: deps });
    expect(problems).toHaveLength(6);
    expect(check({ ...base(), dependencies: { ok: '1.2.3', pre: '2.0.0-rc.1', scoped: 'npm:@x/y@1.0.0' } })).toEqual([]);
  });
  it('场景：运行时依赖使用版本范围 —— 指明该依赖必须使用精确版本号', () => {
    for (const spec of ['^8.20.0', '~8.20.0', '>=8', '8.x', 'latest', '*', 'npm:@x/y@^1.0.0']) {
      const problems = check({ ...base(), dependencies: { ajv: spec } });
      expect(problems, spec).toHaveLength(1);
      expect(problems[0]).toContain('dependencies.ajv');
      expect(problems[0]).toContain('精确版本');
    }
    expect(check({ ...base(), optionalDependencies: { x: '^1.0.0' } })).toHaveLength(1);
  });
});

describe('入口收集', () => {
  it('支持字符串形式的 bin 与嵌套的 exports 条件', () => {
    expect(collectEntryPoints({ bin: './bin/x.js', exports: { '.': { import: './dist/i.js', default: './dist/d.js' } } })).toEqual([
      { field: 'bin', target: 'bin/x.js' },
      { field: 'exports["."]["import"]', target: 'dist/i.js' },
      { field: 'exports["."]["default"]', target: 'dist/d.js' },
    ]);
  });
});
