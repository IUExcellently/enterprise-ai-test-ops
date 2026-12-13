import { parseArgs } from 'node:util';
import { readCommitChanges } from '../../adapters/regression-git/changes.js';
import { analyzeRegressionSources } from '../../adapters/regression-git/source-graph.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { readReviewFile } from './review-bundle.js';
const help = '用法：testops regression-source <base完整SHA> <target完整SHA> <映射.json> [--json]。只读指定提交和清单内的源码，输出待审回归候选；不运行源码或派发测试。\n';
export function runRegressionSource(argv, io, cwd = process.cwd()) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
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
    try {
        const input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readReviewFile(file, 64 * 1024)));
        const result = analyzeRegressionSources(cwd, readCommitChanges(cwd, base, target), input);
        io.stdout(JSON.stringify(result, null, args.values.json ? undefined : 2) + '\n');
        return ExitCode.Success;
    }
    catch {
        io.stderr('无法核验提交、源文件或用例映射，未派发回归。\n');
        return ExitCode.Failure;
    }
}
