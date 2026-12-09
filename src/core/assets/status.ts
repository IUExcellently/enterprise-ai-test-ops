import type { AttemptStatus, ExecutionAttempt, TestStatus } from './generated/types.js';

/** 没有任何尝试时，执行记录允许的最终状态。 */
export const STATUSES_WITHOUT_ATTEMPTS: readonly TestStatus[] = ['Not Run', 'Blocked', 'Skipped'];

/** 会让"之后通过"被判为 Flaky 的尝试状态。Blocked 说明的是环境问题，不构成不稳定（design D7）。 */
const UNSTABLE_ATTEMPT_STATUSES: readonly AttemptStatus[] = ['Failed', 'Error'];

/**
 * 由尝试序列推导执行记录的最终状态。
 * 没有尝试时无法推导，返回 undefined，由调用方检查声明的状态是否属于 STATUSES_WITHOUT_ATTEMPTS。
 */
export function deriveExecutionStatus(attempts: readonly Pick<ExecutionAttempt, 'status'>[]): TestStatus | undefined {
  const last = attempts.at(-1);
  if (!last) return undefined;
  if (last.status === 'Passed' && attempts.slice(0, -1).some((a) => UNSTABLE_ATTEMPT_STATUSES.includes(a.status))) {
    return 'Flaky';
  }
  return last.status;
}

/** 只有 Passed 计为通过；Flaky、Not Run、Blocked、Skipped、Error 都不计入（05 号规范）。 */
export function countsAsPassed(status: TestStatus): boolean {
  return status === 'Passed';
}
