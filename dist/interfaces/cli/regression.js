import { join } from 'node:path';
import { loadReviewFile } from './review-bundle.js';
import { parseArgs } from 'node:util';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { compareRegression } from '../../core/assessment/regression.js';
import { ExitCode } from '../../shared/exit-codes.js';
const help = '用法：testops regression <故障运行目录> <后续运行目录> --case <用例ID> --configuration <配置ID> [--json]\n只读比较单个用例与配置，不执行或关闭缺陷。\n';
export function runRegression(argv, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: { case: { type: 'string' }, configuration: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(help);
        return ExitCode.Success;
    }
    const [a, b] = args.positionals, caseId = args.values.case, config = args.values.configuration;
    if (!a || !b || args.positionals.length !== 2 || !caseId || !/^tc-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(caseId) || !config || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(config)) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    try {
        const proof = (root) => { try {
            return loadReviewFile(join(root, 'table-core-binding.txt'), 2048);
        }
        catch {
            return undefined;
        } };
        const r = compareRegression(scanAssetPath(a), scanAssetPath(b), caseId, config, [proof(a), proof(b)]);
        io.stdout(JSON.stringify(r, null, args.values.json ? undefined : 2) + '\n');
        return r.outcome === 'observed-recovery' ? ExitCode.Success : ExitCode.Failure;
    }
    catch {
        io.stdout('{"reportVersion":1,"outcome":"inconclusive","reason":"unreadable-input"}\n');
        return ExitCode.Failure;
    }
}
