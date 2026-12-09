// @ts-check
import { describe, expect, it } from 'vitest';

import { runVerifySteps, VERIFY_STEPS } from './verify-steps.mjs';

describe('统一验证命令', () => {
  it('步骤覆盖 spec 要求的八项检查且顺序固定', () => {
    expect(VERIFY_STEPS.map((s) => s.name)).toEqual([
      'typecheck',
      'lint',
      'test',
      'check:boundaries',
      'check:licenses',
      'check:package',
      'check:dist',
      'check:governance',
    ]);
  });

  it('场景：全部通过 —— 整体成功并列出每个步骤', () => {
    /** @type {string[]} */
    const lines = [];
    const r = runVerifySteps(() => 0, (l) => lines.push(l));
    expect(r.ok).toBe(true);
    for (const s of VERIFY_STEPS) expect(lines.join('\n')).toContain(`通过  ${s.name}`);
  });

  it('场景：某一步失败 —— 整体失败、指明失败步骤，且该步骤不被报告为通过', () => {
    /** @type {string[]} */
    const lines = [];
    /** @type {string[]} */
    const executed = [];
    const r = runVerifySteps(
      (s) => {
        executed.push(s.name);
        return s.name === 'test' ? 1 : 0;
      },
      (l) => lines.push(l),
    );
    const out = lines.join('\n');
    expect(r.ok).toBe(false);
    expect(out).toContain('失败  test');
    expect(out).not.toContain('通过  test');
    expect(out).toContain('失败的步骤：test');
    // 失败后继续执行后续步骤，一次暴露所有问题
    expect(executed).toEqual(VERIFY_STEPS.map((s) => s.name));
  });

  it('进程被信号终止（退出码为 null）时视为失败', () => {
    const r = runVerifySteps((s) => (s.name === 'lint' ? null : 0), () => undefined);
    expect(r.ok).toBe(false);
  });
});
