import { parseArgs } from 'node:util';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { traceAssets } from '../../core/traceability/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
export const TRACE_HELP = '用法：testops trace <assets-dir> [--json]\n只读查看规范资产声明及缺口，不执行测试。\n';
export function runTrace(argv, _ctx, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(TRACE_HELP);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(TRACE_HELP);
        return ExitCode.Success;
    }
    const [target] = args.positionals;
    if (!target || args.positionals.length !== 1) {
        io.stderr(TRACE_HELP);
        return ExitCode.Usage;
    }
    try {
        const r = traceAssets(scanAssetPath(target));
        const lines = [
            ...r.requirements.map(x => [x.id + '@' + x.version, x.review, x.missingCriterion ? '缺验收标准' : '有关联验收标准']),
            ...r.criteria.map(x => [x.id + '@' + x.version, x.review, x.requirement, x.verification, x.missingCase ? '缺用例' : '有关联用例']),
            ...r.cases.map(x => [x.id + '@' + x.version, x.review, x.criteria.join(',') || '未关联标准', x.testType, x.automation, x.entryDeclared ? '已声明入口' : '无入口']),
        ];
        io.stdout((args.values.json ? JSON.stringify(r) : lines.map(x => x.join('\t')).join('\n')) + '\n');
        return ExitCode.Success;
    }
    catch {
        const error = '无法生成追溯报告，请检查是否为完整规范资产目录，并运行 testops validate。';
        if (args.values.json)
            io.stdout(JSON.stringify({ reportVersion: 1, error: 'invalid-asset-scope' }) + '\n');
        else
            io.stderr(error + '\n');
        return ExitCode.Failure;
    }
}
