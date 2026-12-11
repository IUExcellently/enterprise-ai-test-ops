import { lstatSync, realpathSync, writeFileSync, linkSync, unlinkSync, mkdtempSync, rmdirSync } from 'node:fs';
import { resolve, dirname, basename, join, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assess } from '../../core/assessment/model.js';
import { renderTableResults, renderTableResultsXlsx } from '../../core/table-results/index.js';
import { readDraftInput } from '../../adapters/fs-draft-store/index.js';
import { MAX_INTAKE_MANIFEST_BYTES } from '../../core/table-intake/review.js';
import { renderReport } from '../../core/assessment/render.js';
import { ExitCode } from '../../shared/exit-codes.js';
export function runAssessment(command, argv, io) {
    const help = command === 'gate' ? 'testops gate <run-dir> [--json]' : 'testops report <run-dir> [--format json|markdown|html|junit|csv|xlsx] [--table-manifest <file>] [--out <new.xlsx>]';
    const usage = () => {
        io.stderr('用法：' + help + '\n');
        return ExitCode.Usage;
    };
    let parsed;
    try {
        parsed = parseArgs({
            args: [...argv],
            allowPositionals: true,
            strict: true,
            options: {
                help: { type: 'boolean', short: 'h' },
                json: { type: 'boolean' },
                ...(command === 'report' ? { format: { type: 'string' }, out: { type: 'string' }, 'table-manifest': { type: 'string' } } : {}),
            },
        });
    }
    catch {
        return usage();
    }
    if (parsed.values.help) {
        io.stdout(help + '\nXLSX 独占创建新文件；其余输出至标准输出，不修改运行目录。\n');
        return ExitCode.Success;
    }
    const [target, ...extra] = parsed.positionals;
    const format = parsed.values.format ?? (parsed.values.json ? 'json' : 'markdown');
    if (!target ||
        extra.length ||
        typeof format !== 'string' ||
        !['markdown', 'json', 'html', 'junit', 'csv', 'xlsx'].includes(format) ||
        (parsed.values.json && format !== 'json'))
        return usage();
    const table = parsed.values["table-manifest"];
    const out = parsed.values.out;
    if ((format === "csv" || format === "xlsx") !== Boolean(table) || (format === "xlsx") !== Boolean(out))
        return usage();
    if (format === "xlsx" && typeof out === "string" && typeof table === "string") {
        if (!out.toLowerCase().endsWith(".xlsx"))
            return usage();
        try {
            if (out.split(/[\\/]/).includes('..'))
                throw new Error("拒绝上级目录跳转");
            const parent = dirname(resolve(out)), run = realpathSync(target);
            for (let d = parent;; d = dirname(d)) {
                if (!lstatSync(d).isDirectory())
                    throw new Error("拒绝符号链接父目录");
                if (dirname(d) === d)
                    break;
            }
            if (parent === run || parent.startsWith(run + sep))
                throw new Error("拒绝写入运行目录");
            const data = renderTableResultsXlsx(scanAssetPath(target), readDraftInput(table, MAX_INTAKE_MANIFEST_BYTES));
            const scratch = mkdtempSync(join(parent, '.testops-report-')), temp = join(scratch, 'result');
            try {
                writeFileSync(temp, data, { flag: 'wx', mode: 0o600 });
                linkSync(temp, join(parent, basename(out)));
            }
            finally {
                try {
                    unlinkSync(temp);
                }
                finally {
                    rmdirSync(scratch);
                }
            }
            io.stdout('已独占创建 XLSX 结果文件。\n');
            return ExitCode.Success;
        }
        catch {
            io.stderr('拒绝导出：请核对正式运行、清单、输出位置和已有文件。\n');
            return ExitCode.Failure;
        }
    }
    if (format === "csv" && typeof table === "string") {
        try {
            io.stdout(renderTableResults(scanAssetPath(target), readDraftInput(table, MAX_INTAKE_MANIFEST_BYTES)));
            return ExitCode.Success;
        }
        catch {
            io.stderr("拒绝回填：原表清单与正式运行的固定快照、脚本或配置不能核验。\n");
            return ExitCode.Failure;
        }
    }
    let result;
    try {
        result = assess(scanAssetPath(target));
    }
    catch {
        result = {
            reportVersion: 1,
            valid: false,
            gate: { outcome: 'invalid', reasons: ['run-unreadable'] },
            businessAcceptance: 'not-assessed',
        };
    }
    if (command === 'report')
        io.stdout(renderReport(result, format));
    else if (parsed.values.json)
        io.stdout(JSON.stringify({ reportVersion: 1, valid: result.valid, gate: result.gate, businessAcceptance: result.businessAcceptance }, null, 2) +
            '\n');
    else
        io.stdout('质量门禁：' +
            result.gate.outcome +
            '；人工验收：未评定。\n' +
            (result.valid
                ? result.gate.checks
                    .map((c) => c.id + ' ' + c.outcome + '：' + c.reason + '（实际 ' + c.actual + '，要求 ' + c.expected + '）')
                    .join('\n')
                : result.gate.reasons.join(', ')) +
            '\n');
    return result.valid && (command === 'report' || result.gate.outcome === 'passed') ? ExitCode.Success : ExitCode.Failure;
}
