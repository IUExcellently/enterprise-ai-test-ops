// @ts-check
// 答案隔离、用例与参考测试一一对应、示例应用不被产品引用（spec "测试资产与答案隔离""参考测试资产与参考测试套件""示例应用不是产品依赖"）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';

/** @param {string} text @returns {unknown} */
const parseUnknown = (text) => JSON.parse(text);
/** @param {string} text @returns {unknown} */
const parseYaml = (text) => parse(text);

const APP = fileURLToPath(new URL('.', import.meta.url));
const REPO = join(APP, '../..');

/** @param {string} dir @returns {string[]} */
function walk(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** @type {{ defects: { id: string, title: string, requirement: string, detectedBy: string[] }[] }} */
const catalog = /** @type {never} */ (parseUnknown(readFileSync(join(APP, 'defects/catalog.json'), 'utf8')));
const assetFiles = walk(join(APP, 'testops')).filter((f) => /\.ya?ml$/.test(f));
/** @type {{ kind: string, id: string, automation?: { entry?: string } }[]} */
const assets = assetFiles.map((f) => /** @type {never} */ (parseYaml(readFileSync(f, 'utf8'))));
const testCases = assets.filter((a) => a.kind === 'TestCase');
const specFiles = walk(join(APP, 'tests')).filter((f) => f.endsWith('.spec.mjs'));

/** 从参考测试源码中取出 `tag: '@tc-...'`。 @param {string} source */
const tagsIn = (source) => [...source.matchAll(/tag:\s*'@(tc-[a-z0-9-]+)'/g)].map((m) => m[1] ?? '');

describe('答案隔离', () => {
  const leaks = [/kd-\d{2}/, /@defect/, /catalog\.json/, ...catalog.defects.map((d) => d.title)];
  const publicFiles = [...assetFiles, ...specFiles, join(APP, 'tests/support/fixtures.mjs'), join(APP, 'playwright.config.mjs')];

  it.each(publicFiles.map((f) => [relative(APP, f), f]))('%s 不含缺陷 ID、标记、清单位置和缺陷标题', (_name, file) => {
    const text = readFileSync(file, 'utf8');
    for (const leak of leaks) {
      expect(typeof leak === 'string' ? text.includes(leak) : leak.test(text), String(leak)).toBe(false);
    }
  });

  it('说明文档不含缺陷 ID 和缺陷标题', () => {
    const text = readFileSync(join(APP, 'README.md'), 'utf8');
    expect(text).not.toMatch(/kd-\d{2}/);
    for (const d of catalog.defects) expect(text.includes(d.title), d.title).toBe(false);
  });
});

describe('测试用例与参考测试一一对应', () => {
  const tags = specFiles.flatMap((f) => tagsIn(readFileSync(f, 'utf8')));
  const caseIds = testCases.map((t) => t.id).sort();

  it('每个用例恰好有一个参考测试，每个参考测试都对应一个用例', () => {
    expect([...tags].sort()).toEqual(caseIds);
    expect(new Set(tags).size).toBe(tags.length);
  });

  it('用例的自动化入口文件存在且包含该用例的参考测试', () => {
    for (const tc of testCases) {
      const entry = tc.automation?.entry ?? '';
      expect(existsSync(join(APP, entry)), `${tc.id} -> ${entry}`).toBe(true);
      expect(tagsIn(readFileSync(join(APP, entry), 'utf8')), tc.id).toContain(tc.id);
    }
  });

  it('缺陷清单引用的用例和需求都存在', () => {
    const reqIds = assets.filter((a) => a.kind === 'Requirement').map((a) => a.id);
    for (const d of catalog.defects) {
      expect(reqIds, d.id).toContain(d.requirement);
      for (const tc of d.detectedBy) expect(caseIds, d.id).toContain(tc);
    }
  });
});

describe('示例应用不是产品依赖', () => {
  it('src/ 与 bin/ 中没有任何文件引用 examples/', () => {
    const files = [...walk(join(REPO, 'src')), ...walk(join(REPO, 'bin'))].filter((f) => /\.[cm]?[jt]s$/.test(f));
    const offenders = files.filter((f) => /examples\//.test(readFileSync(f, 'utf8')));
    expect(offenders.map((f) => relative(REPO, f))).toEqual([]);
  });

  it('发布文件白名单与运行时依赖不包含示例应用及其工具', () => {
    const pkg = /** @type {{ files: string[], dependencies: Record<string, string> }} */ (parseUnknown(readFileSync(join(REPO, 'package.json'), 'utf8')));
    expect(pkg.files.some((f) => f.startsWith('examples'))).toBe(false);
    // 安装包包含固定 Playwright Core 与源码解析器，不包含示例应用或 @playwright/test。
    expect(Object.keys(pkg.dependencies).sort()).toEqual(['ajv', 'ajv-formats', 'playwright-core', 'typescript', 'yaml']);
    expect(pkg.dependencies['playwright-core']).toBe('1.65.2');
    expect(pkg.dependencies.typescript).toBe('6.0.3');
  });
});
