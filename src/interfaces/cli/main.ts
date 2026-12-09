import { parseArgs } from 'node:util';

import { ExitCode } from '../../shared/exit-codes.js';
import type { CliContext, CliIo } from './io.js';
import { runValidate } from './validate.js';

// 类型原先定义在本文件，移到 io.ts 是为了避免与 validate.ts 形成循环依赖；这里保留导出，已有导入方不受影响
export type { CliContext, CliIo } from './io.js';

const HELP_TEXT = (ctx: CliContext): string =>
  [
    `${ctx.name} ${ctx.version}`,
    '',
    '用法：',
    '  testops [选项]',
    '  testops <命令> [参数]',
    '',
    '命令：',
    '  validate <path> [--json]   校验测试资产文件（运行 testops validate --help 查看说明）',
    '',
    '选项：',
    '  -v, --version   输出版本号',
    '  -h, --help      输出本帮助',
    '',
    '当前只提供资产校验，测试执行能力尚未提供。',
    '',
  ].join('\n');

/**
 * 解析参数并执行，返回退出码。
 * 本函数不调用 process.exit，由入口脚本决定何时退出，便于测试。
 */
export function runCli(argv: readonly string[], ctx: CliContext, io: CliIo): ExitCode {
  // 子命令自己解析参数；这里只做分发，不引入 CLI 框架（完整的命令体系由后续 Change 建设）
  if (argv[0] === 'validate') return runValidate(argv.slice(1), ctx, io);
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
