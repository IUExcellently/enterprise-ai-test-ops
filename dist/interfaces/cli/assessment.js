import { parseArgs } from 'node:util';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assess } from '../../core/assessment/model.js';
import { renderTableResults } from '../../core/table-results/index.js';
import { readDraftInput } from '../../adapters/fs-draft-store/index.js';
import { MAX_INTAKE_MANIFEST_BYTES } from '../../core/table-intake/review.js';
import { renderReport } from '../../core/assessment/render.js';
import { ExitCode } from '../../shared/exit-codes.js';
export function runAssessment(command, argv, io) {
    const help = command === 'gate' ? 'testops gate <run-dir> [--json]' : 'testops report <run-dir> [--format json|markdown|html|junit|csv] [--table-manifest <file>]';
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
                ...(command === 'report' ? { format: { type: 'string' }, 'table-manifest': { type: 'string' } } : {}),
            },
        });
    }
    catch {
        return usage();
    }
    if (parsed.values.help) {
        io.stdout(help + '\n只读；输出至标准输出，不修改运行目录。\n');
        return ExitCode.Success;
    }
    const [target, ...extra] = parsed.positionals;
    const format = parsed.values.format ?? (parsed.values.json ? 'json' : 'markdown');
    if (!target ||
        extra.length ||
        typeof format !== 'string' ||
        !['markdown', 'json', 'html', 'junit', 'csv'].includes(format) ||
        (parsed.values.json && format !== 'json'))
        return usage();
    const table = parsed.values["table-manifest"];
    if ((format === "csv") !== Boolean(table))
        return usage();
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
