// @ts-check
// 用 scripts/__fixtures__/boundaries 下的样例验证 .dependency-cruiser.cjs 的分层规则。
// 直接调用 dependency-cruiser 的命令行入口，确保测试的就是 npm run check:boundaries 实际使用的配置。
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('..', import.meta.url));
const depcruiseBin = fileURLToPath(new URL('../node_modules/dependency-cruiser/bin/dependency-cruiser.mjs', import.meta.url));

/**
 * @param {string} target 相对仓库根目录的路径
 * @returns {{ status: number | null, violations: { rule: string, from: string, to: string, cycle: string[] }[] }}
 */
function cruise(target) {
  /** @param {string} outputType */
  const exec = (outputType) =>
    spawnSync(process.execPath, [depcruiseBin, target, '--config', '.dependency-cruiser.cjs', '--output-type', outputType], {
      cwd: root,
      encoding: 'utf8',
      // 完整依赖图超过 spawnSync 的默认 1 MiB；保留有界缓冲和明确诊断。
      maxBuffer: 8 * 1024 * 1024,
    });
  // json 输出格式总是以 0 退出，退出码只能从默认的 err 输出格式获得（与 npm run check:boundaries 一致）
  const errRun = exec('err');
  const jsonRun = exec('json');
  if (errRun.error) throw errRun.error;
  if (jsonRun.error) throw jsonRun.error;
  if (jsonRun.status !== 0) throw new Error('依赖图 JSON 生成失败：' + jsonRun.stderr);
  /** @type {unknown} */
  const raw = JSON.parse(jsonRun.stdout);
  const json = /** @type {{ summary: { violations: { rule: { name: string }, from: string, to: string, cycle?: { name: string }[] }[] } }} */ (raw);
  return {
    status: errRun.status,
    violations: json.summary.violations.map((v) => ({
      rule: v.rule.name,
      from: v.from,
      to: v.to,
      cycle: (v.cycle ?? []).map((c) => c.name),
    })),
  };
}

// Windows ARM64 和资源受限运行器启动两次真实 Node CLI 注册表需额外时间。
describe('分层边界检查', { timeout: 30_000 }, () => {
  it('场景：核心层引用接入层 —— 失败并指明违规文件与被导入模块', () => {
    const r = cruise('scripts/__fixtures__/boundaries/core-to-interfaces/src');
    expect(r.status).not.toBe(0);
    const v = r.violations.find((x) => x.rule === 'core-is-innermost');
    expect(v?.from).toContain('src/core/engine.ts');
    expect(v?.to).toContain('src/interfaces/cli/render.ts');
  });

  it('场景：存在循环依赖 —— 失败并列出循环路径', () => {
    const r = cruise('scripts/__fixtures__/boundaries/circular/src');
    expect(r.status).not.toBe(0);
    const circular = r.violations.find((v) => v.rule === 'no-circular');
    expect(circular).toBeDefined();
    expect(circular?.cycle.join(' ')).toMatch(/src\/core\/(a|b)\.ts/);
  });

  it('合规的依赖方向通过', () => {
    const r = cruise('scripts/__fixtures__/boundaries/clean/src');
    expect(r.status).toBe(0);
    expect(r.violations).toEqual([]);
  });

  it('真实 src/ 没有违规', () => {
    const r = cruise('src');
    expect(r.status).toBe(0);
    expect(r.violations).toEqual([]);
  });
});
