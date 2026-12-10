import { parseArgs } from 'node:util';
import { draftLocal } from '../../adapters/fs-draft-store/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
export const DRAFT_HELP = '用法：testops draft <outline.json> --out <新目录> [--dry-run] [--json]\n输出始终为未批准草案。预演不会写入。\n';
export function runDraft(argv, _ctx, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, options: { out: { type: 'string' }, 'dry-run': { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(DRAFT_HELP);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(DRAFT_HELP);
        return ExitCode.Success;
    }
    const [input] = args.positionals;
    if (!input || args.positionals.length !== 1 || !args.values.out) {
        io.stderr(DRAFT_HELP);
        return ExitCode.Usage;
    }
    try {
        const dryRun = !!args.values['dry-run'];
        const summary = draftLocal(input, args.values.out, dryRun);
        io.stdout((args.values.json ? JSON.stringify({ reportVersion: 1, dryRun, summary }) : (dryRun ? '预演' : '已写入待审草案') + '：需求 ' + summary.requirements + '，标准 ' + summary.criteria + '，用例 ' + summary.cases + '；缺标准 ' + summary.missingCriterion + '，缺用例 ' + summary.missingCase + '，人工标准 ' + summary.manualCriteria + '，未映射用例 ' + summary.unmappedCases) + '\n');
        return ExitCode.Success;
    }
    catch {
        if (args.values.json)
            io.stdout('{"reportVersion":1,"error":"draft-rejected"}\n');
        else
            io.stderr('无法生成草案：请检查提纲、权限以及目标目录是否已存在。\n');
        return ExitCode.Failure;
    }
}
