// @ts-check
// 构建产物一致性检查的纯逻辑部分：比较两个目录树、解析 Git 输出。不调用构建，便于用夹具测试。
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';

/**
 * 计算目录下每个文件的 SHA-256，键为使用 / 分隔的相对路径。目录不存在时返回空表。
 * @param {string} dir
 * @returns {Map<string, string>}
 */
export function hashTree(dir) {
  /** @type {Map<string, string>} */
  const out = new Map();
  if (!existsSync(dir)) return out;
  /** @param {string} d */
  const walk = (d) => {
    for (const entry of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, entry.name);
      if (entry.isDirectory()) walk(p);
      else out.set(relative(dir, p).split('\\').join('/'), createHash('sha256').update(readFileSync(p)).digest('hex'));
    }
  };
  walk(dir);
  return out;
}

/**
 * 比较"干净重新构建的结果"与"入库产物"。
 * @param {Map<string, string>} expected 干净重新构建的结果
 * @param {Map<string, string>} actual 工作区中的入库产物
 */
export function compareTrees(expected, actual) {
  const modified = [...expected.keys()].filter((k) => actual.has(k) && actual.get(k) !== expected.get(k)).sort();
  const missing = [...expected.keys()].filter((k) => !actual.has(k)).sort();
  const extra = [...actual.keys()].filter((k) => !expected.has(k)).sort();
  return { modified, missing, extra, ok: modified.length + missing.length + extra.length === 0 };
}

/**
 * 解析 `git status --porcelain` 的输出，返回有变化的路径及其状态码。
 * @param {string} porcelain
 * @returns {{ code: string, path: string }[]}
 */
export function parsePorcelain(porcelain) {
  return porcelain
    .split('\n')
    .filter((l) => l.trim() !== '')
    .map((l) => ({ code: l.slice(0, 2), path: l.slice(3) }));
}

/**
 * 把比较结果和 Git 检查结果整理成问题列表。
 * @param {ReturnType<typeof compareTrees>} diff
 * @param {string[]} ignored 被 Git 忽略的产物文件
 * @param {{ code: string, path: string }[] | undefined} gitChanges 仅在 CI 严格模式下提供
 * @returns {string[]}
 */
export function describeProblems(diff, ignored, gitChanges) {
  /** @type {string[]} */
  const problems = [];
  for (const f of diff.modified) problems.push(`内容与重新构建的结果不一致：dist/${f}`);
  for (const f of diff.missing) problems.push(`缺失（源码会生成但 dist/ 中没有）：dist/${f}`);
  for (const f of diff.extra) problems.push(`多余（源码已不再生成）：dist/${f}`);
  for (const f of ignored) problems.push(`被 Git 忽略，提交时会遗漏：${f}`);
  for (const c of gitChanges ?? []) {
    const kind = c.code.includes('?') ? '未跟踪' : c.code.includes('D') ? '已删除但未提交' : '有未提交的修改';
    problems.push(`[CI] ${kind}：${c.path}`);
  }
  return problems;
}
