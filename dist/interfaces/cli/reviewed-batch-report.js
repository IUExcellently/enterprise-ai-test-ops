import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseAssetBytes } from '../../core/assets/index.js';
import { digestTableBytes } from '../../core/table-intake/review.js';
import { renderReviewedBatchReport, validateReviewedBatchReport } from '../../core/table-batch-results/reviewed-dispatch-report.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
export const REVIEWED_BATCH_REPORT_HELP = '用法：testops reviewed-batch-report <快照.json> --digest <独立给定的 sha256 摘要> [--format json|html|csv|xlsx] [--out <新文件>]\n只读核对已固化合成批次投影，不核签、不接账本、不运行。XLSX 必须指定新文件。\n';
/** 公开消费者入口只读已固定结果，不能接收账户、授权或调度输入。 */
export function runReviewedBatchReport(argv, io) {
    try {
        const a = parseArgs({ args: [...argv], allowPositionals: true, options: { digest: { type: 'string' }, format: { type: 'string' }, out: { type: 'string' }, help: { type: 'boolean', short: 'h' } } });
        if (a.values.help) {
            io.stdout(REVIEWED_BATCH_REPORT_HELP);
            return ExitCode.Success;
        }
        const { digest, format = 'json', out } = a.values;
        if (a.positionals.length !== 1 || !digest || !/^sha256:[a-f0-9]{64}$/u.test(digest) ||
            !['json', 'csv', 'html', 'xlsx'].includes(format) || (format === 'xlsx' && !out)) {
            io.stderr(REVIEWED_BATCH_REPORT_HELP);
            return ExitCode.Usage;
        }
        const bytes = loadReviewFile(a.positionals[0], 1024 * 1024);
        if (digestTableBytes(bytes) !== digest) {
            io.stderr('合成批次快照摘要不匹配。\n');
            return ExitCode.Failure;
        }
        const parsed = parseAssetBytes(bytes, 'reviewed-batch-report.json', 'json');
        if (!parsed.ok)
            throw Error('invalid-snapshot');
        const rendered = renderReviewedBatchReport(validateReviewedBatchReport(parsed.value), format);
        if (out)
            writeFileSync(out, rendered, { mode: 0o600, flag: 'wx' });
        else
            io.stdout(rendered.toString('utf8'));
        return ExitCode.Success;
    }
    catch {
        io.stderr('合成批次快照无效，或输出目标已存在。\n');
        return ExitCode.Failure;
    }
}
