import { parseArgs } from 'node:util';
import { readCommitChanges } from '../../adapters/regression-git/changes.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { recommendRegression, regressionDossier } from '../../core/assessment/change-impact.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { readReviewFile } from './review-bundle.js';
const help = '用法：testops regression-impact <base完整提交> <target完整提交> <映射.json> [--json] [--before <运行目录> --after <运行目录> --case <用例ID> --configuration <配置>]。在已授权仓库根目录只读分析，不执行回归。\n';
export function runRegressionImpact(argv, io, cwd = process.cwd()) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: { before: { type: 'string' }, after: { type: 'string' }, case: { type: 'string' }, configuration: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(help);
        return ExitCode.Success;
    }
    const [base, target, file] = args.positionals;
    if (!base || !target || !file || args.positionals.length !== 3) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    const { before, after, case: caseId, configuration } = args.values;
    if ([before, after, caseId, configuration].some(v => v !== undefined) && (!before || !after || !caseId || !configuration)) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    try {
        const bytes = readReviewFile(file, 256 * 1024);
        const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
        const diff = readCommitChanges(cwd, base, target), result = recommendRegression(diff, input);
        let dossier;
        if (before && after && caseId && configuration) {
            if (!result.recommendations.some(r => r.caseId === caseId))
                throw new Error('case-not-in-map');
            dossier = regressionDossier(scanAssetPath(before), scanAssetPath(after), caseId, configuration, diff);
        }
        io.stdout(JSON.stringify({ ...result, ...(dossier ? { dossier } : {}) }, null, args.values.json ? undefined : 2) + '\n');
        return dossier && dossier.outcome !== 'observed-recovery' ? ExitCode.Failure : ExitCode.Success;
    }
    catch {
        io.stderr('无法核验本地提交或用例映射，未运行测试。\n');
        return ExitCode.Failure;
    }
}
