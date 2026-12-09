import { parseArgs } from 'node:util';
import { scanAssetPath, ScanTargetError } from '../../adapters/fs-asset-source/index.js';
import { printable, validateAssets, type Issue, type ValidationReport } from '../../core/assets/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
import type { CliContext, CliIo } from './io.js';

/** validate --json 输出的格式版本，属于公开契约。 */
export const VALIDATE_REPORT_VERSION = 1;

export const VALIDATE_HELP = [
  '用法：',
  '  testops validate <path> [--json]',
  '',
  '校验测试资产文件（只读，不修改任何文件，不访问网络）。',
  '  <path> 为文件：只做解析、Schema 与文档内规则检查，不检查引用。',
  '  <path> 为目录：把该目录视为完整的引用范围，另做引用完整性检查。',
  '',
  '选项：',
  '  --json       以 JSON 输出结果，标准输出只包含一个 JSON 对象',
  '  -h, --help   输出本帮助',
  '',
  '退出码：0 没有错误（可以有警告）；1 存在错误或超过资源上限；2 用法错误。',
  '',
].join('\n');

const SEVERITY_TEXT: Readonly<Record<Issue['severity'], string>> = { error: '错误', warning: '警告', info: '信息' };

/**
 * validate 子命令：只负责参数、输出与退出码，校验逻辑全部在核心层（design D12）。
 */
export function runValidate(argv: readonly string[], ctx: CliContext, io: CliIo): ExitCode {
  let parsed: { values: { json?: boolean | undefined; help?: boolean | undefined }; positionals: string[] };
  try {
    parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      strict: true,
      options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return usage(io, message);
  }
  if (parsed.values.help === true) {
    io.stdout(VALIDATE_HELP);
    return ExitCode.Success;
  }
  const [target, ...extra] = parsed.positionals;
  if (target === undefined) return usage(io, '缺少要校验的路径');
  if (extra.length > 0) return usage(io, `多余的参数：${extra.map((e) => printable(e)).join(' ')}`);

  let report: ValidationReport;
  try {
    report = validateAssets(scanAssetPath(target));
  } catch (error) {
    if (error instanceof ScanTargetError) return usage(io, printable(error.message, 300));
    throw error;
  }
  if (parsed.values.json === true) {
    io.stdout(`${JSON.stringify(toJson(report, target, ctx), null, 2)}\n`);
  } else {
    io.stdout(toText(report));
  }
  return report.ok ? ExitCode.Success : ExitCode.Failure;
}

function usage(io: CliIo, message: string): ExitCode {
  io.stderr(`错误：${message}\n用法：testops validate <path> [--json]\n运行 testops validate --help 查看说明。\n`);
  return ExitCode.Usage;
}

/** JSON 输出结构（reportVersion 1）。字段顺序固定，便于人工比对。 */
function toJson(report: ValidationReport, target: string, ctx: CliContext) {
  return {
    reportVersion: VALIDATE_REPORT_VERSION,
    tool: { name: ctx.name, version: ctx.version },
    target: { path: target, mode: report.mode },
    ok: report.ok,
    summary: report.summary,
    references: report.references,
    issues: report.issues.map((i) => ({
      severity: i.severity,
      code: i.code,
      file: i.file,
      ...(i.pointer === undefined ? {} : { pointer: i.pointer }),
      ...(i.line === undefined ? {} : { line: i.line, column: i.column }),
      ...(i.assetId === undefined ? {} : { assetId: i.assetId }),
      message: i.message,
    })),
  };
}

function toText(report: ValidationReport): string {
  const lines = report.issues.map((i) => {
    const where = [printable(i.file || '.'), i.line === undefined ? '' : `${i.line}:${i.column ?? 0}`, i.pointer ? printable(i.pointer) : '']
      .filter(Boolean)
      .join(' ');
    return `${SEVERITY_TEXT[i.severity]}  ${where}  [${i.code}] ${printable(i.message, 500)}`;
  });
  const s = report.summary;
  const r = report.references;
  const refText = r.checked
    ? `引用 ${r.total} 个，已解析 ${r.resolved}，未解析 ${r.unresolved}，外部链接 ${r.external} 个未校验`
    : `单文件模式未检查引用（${r.notChecked} 个），外部链接 ${r.external} 个未校验`;
  lines.push(
    `校验结果：${report.ok ? '通过' : '不通过'}。模式：${report.mode === 'file' ? '单文件' : '目录'}；` +
      `文件 ${s.files} 个，文档 ${s.documents} 个（有效 ${s.validDocuments} 个）；` +
      `错误 ${s.errors}，警告 ${s.warnings}，信息 ${s.infos}；${refText}。`,
  );
  return `${lines.join('\n')}\n`;
}
