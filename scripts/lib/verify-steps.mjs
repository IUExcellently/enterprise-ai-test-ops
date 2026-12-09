// @ts-check
// 统一验证的步骤编排。执行方式通过参数注入，测试时可以替换为假的执行器。

/** 统一验证的步骤，顺序即执行顺序；name 是 package.json 中的脚本名。 */
export const VERIFY_STEPS = [
  { name: 'typecheck', label: '类型检查' },
  { name: 'lint', label: '代码检查' },
  { name: 'test', label: '单元测试' },
  { name: 'check:boundaries', label: '分层边界检查' },
  { name: 'check:licenses', label: '依赖许可证检查' },
  { name: 'check:package', label: '安装清单检查' },
  { name: 'check:dist', label: '构建产物一致性检查' },
  { name: 'check:governance', label: '规范完整性检查' },
];

/**
 * @typedef {object} StepResult
 * @property {string} name
 * @property {string} label
 * @property {boolean} ok
 * @property {number | null} status
 * @property {number} durationMs
 */

/**
 * 依次执行全部步骤。某一步失败后仍继续执行后续步骤，以便一次看到所有问题；
 * 但只要有一步失败，整体结果就是失败。
 * @param {(step: { name: string, label: string }) => number | null} exec  返回进程退出码
 * @param {(line: string) => void} log
 * @param {{ name: string, label: string }[]} [steps]
 */
export function runVerifySteps(exec, log, steps = VERIFY_STEPS) {
  /** @type {StepResult[]} */
  const results = [];
  for (const step of steps) {
    log(`\n==> [${step.name}] ${step.label}`);
    const started = Date.now();
    const status = exec(step);
    results.push({ ...step, ok: status === 0, status, durationMs: Date.now() - started });
  }

  log('\n统一验证结果：');
  for (const r of results) {
    log(`  ${r.ok ? '通过' : '失败'}  ${r.name}（${r.label}，退出码 ${String(r.status)}，${r.durationMs} ms）`);
  }
  const failed = results.filter((r) => !r.ok);
  if (failed.length > 0) {
    log(`失败的步骤：${failed.map((r) => r.name).join('、')}`);
  } else {
    log('全部步骤通过。');
  }
  return { results, ok: failed.length === 0 };
}
