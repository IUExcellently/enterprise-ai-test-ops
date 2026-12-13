import { parseArgs } from 'node:util';
import { inspectWorkerHost, runWorkerDiagnostic } from '../../adapters/browser-worker/index.js';
import { reviewSyntheticPolicySamples } from '../../core/defensive-review/synthetic-policy-review.js';
import { designOfflineControlCards } from '../../core/defensive-review/control-design-cards.js';
import { importOpenApiDrafts } from '../../core/generation/openapi-draft-import.js';
import { readUatReport } from '../../core/uat/workflow.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { readReviewFile } from './review-bundle.js';
const help = [
    '用法：',
    '  testops product-review worker [--probe] [--json]',
    '  testops product-review openapi <接口文档> --format json|yaml --source <标识> [--json]',
    '  testops product-review defensive-design <离线资料.json> [--json]',
    '  testops product-review uat-preview <人工验收材料.json> [--json]',
    '  testops product-review defensive-samples <合成样本.json> [--json]',
    '只读工程入口，不调度正式运行、不授予权限、不联网。--probe 仅启动随包的诊断子进程。',
].join('\n') + '\n';
export function runProductReview(argv, io, signal) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, strict: true,
            options: { format: { type: 'string' }, source: { type: 'string' }, probe: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(help);
        return ExitCode.Success;
    }
    const [command, input] = args.positionals;
    const emit = (data) => io.stdout(JSON.stringify(data, null, args.values.json ? undefined : 2) + '\n');
    const usesDocument = args.values.format !== undefined || args.values.source !== undefined;
    if (usesDocument && command !== 'openapi' || args.values.probe && command !== 'worker') {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (command === 'openapi' && input && args.positionals.length === 2) {
        const { format, source } = args.values;
        if ((format !== 'json' && format !== 'yaml') || !source) {
            io.stderr(help);
            return ExitCode.Usage;
        }
        try {
            emit(importOpenApiDrafts(readReviewFile(input, 1024 * 1024), format, source, new Date().toISOString()));
            return ExitCode.Success;
        }
        catch {
            emit({ kind: 'OpenApiDraftImport', outcome: 'invalid-input', executionAuthorized: false });
            return ExitCode.Failure;
        }
    }
    if ((command === 'uat-preview' || command === 'defensive-design') && input && args.positionals.length === 2) {
        try {
            if (command === 'uat-preview') {
                emit(readUatReport(readReviewFile(input, 128 * 1024)));
            }
            else {
                emit(designOfflineControlCards(new TextDecoder('utf-8', { fatal: true }).decode(readReviewFile(input, 16384))));
            }
            return ExitCode.Success;
        }
        catch {
            emit({ version: 1, outcome: 'invalid-input', executionAuthorized: false });
            return ExitCode.Failure;
        }
    }
    if (command === 'worker' && args.positionals.length === 1) {
        if (args.values.probe) {
            return runWorkerDiagnostic('status', signal).then(result => {
                emit({ ...result, formalReady: false, scope: 'diagnostic-only' });
                return ExitCode.Success;
            }, () => {
                emit({ formalReady: false, outcome: 'worker-probe-failed' });
                return ExitCode.Failure;
            });
        }
        emit(inspectWorkerHost());
        return ExitCode.Success;
    }
    if (!args.values.probe && command === 'defensive-samples' && input && args.positionals.length === 2) {
        try {
            const outcome = reviewSyntheticPolicySamples(new TextDecoder('utf-8', { fatal: true }).decode(readReviewFile(input, 32768)));
            emit(outcome);
            return outcome.conclusion === 'matches-samples' ? ExitCode.Success : ExitCode.Failure;
        }
        catch {
            emit({ version: 1, conclusion: 'invalid-input', formalExecution: 'not-run', formalEvidence: false });
            return ExitCode.Failure;
        }
    }
    io.stderr(help);
    return ExitCode.Usage;
}
