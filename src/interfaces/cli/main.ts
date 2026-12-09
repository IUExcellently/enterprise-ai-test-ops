import { parseArgs } from 'node:util';

import { ExitCode } from '../../shared/exit-codes.js';

/** CLI 运行所需的外部输入，便于在测试中替换输出流而不真正写终端。 */
export interface CliIo {
  readonly stdout: (text: string) => void;
  readonly stderr: (text: string) => void;
}

export interface CliContext {
  readonly name: string;
  readonly version: string;
}

const HELP_TEXT = (ctx: CliContext): string =>
  [
    `${ctx.name} ${ctx.version}`,
    '',
    '用法：',
    '  testops [选项]',
    '',
    '选项：',
    '  -v, --version   输出版本号',
    '  -h, --help      输出本帮助',
    '',
    '当前为工程骨架版本，测试能力尚未提供。',
    '',
  ].join('\n');

/**
 * 解析参数并执行，返回退出码。
 * 本函数不调用 process.exit，由入口脚本决定何时退出，便于测试。
 */
export function runCli(argv: readonly string[], ctx: CliContext, io: CliIo): ExitCode {
  let parsed: ReturnType<typeof parse>;
  try {
    parsed = parse(argv);
  } catch (error) {
    // parseArgs 在遇到未知参数时抛出 TypeError，这里统一转为用法错误
    const message = error instanceof Error ? error.message : String(error);
    io.stderr(`错误：${message}\n运行 testops --help 查看用法。\n`);
    return ExitCode.Usage;
  }

  const [firstPositional] = parsed.positionals;
  if (firstPositional !== undefined) {
    io.stderr(`错误：'${firstPositional}' 不是已知命令。\n运行 testops --help 查看用法。\n`);
    return ExitCode.Usage;
  }

  if (parsed.values.version === true) {
    io.stdout(`${ctx.version}\n`);
    return ExitCode.Success;
  }

  // 未给任何参数时也输出帮助，避免用户面对无输出的命令
  io.stdout(HELP_TEXT(ctx));
  return ExitCode.Success;
}

function parse(argv: readonly string[]) {
  return parseArgs({
    args: [...argv],
    allowPositionals: true,
    strict: true,
    options: {
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
  });
}
