/**
 * 进程退出码约定。
 * 这三个值的含义是对外契约（CI、AI 工具都会据此判断结果），后续版本只能新增，不能改变已有含义。
 */
export const ExitCode = {
  /** 执行成功。 */
  Success: 0,
  /** 运行失败或检查不通过。 */
  Failure: 1,
  /** 用法错误：未知命令、未知参数、参数缺失等。 */
  Usage: 2,
} as const;

export type ExitCode = (typeof ExitCode)[keyof typeof ExitCode];
