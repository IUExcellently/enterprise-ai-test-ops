/** CLI 运行所需的外部输入，便于在测试中替换输出流而不真正写终端。 */
export interface CliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export interface CliContext {
  readonly name: string;
  readonly version: string;
}
