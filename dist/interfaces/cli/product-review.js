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
    '  testops product-review api-lab <workorders|rooms> <normal|fault|recovery> --synthetic-only [--json]',
    '  testops product-review web-graph <合成语义快照.json> [--json]',
    '  testops product-review cache-policy <合成配置.json> [--json]',
    '  testops product-review web-draft <合成语义快照.json> [--json]',
    '  testops product-review asset-policy <本地锁文件.json> <防御配置声明.json> [--json]',
    '  testops product-review resource-task [--json]',
    '  testops product-review defensive-cases <离线资料.json> [--json]',
    '  testops product-review api-dataset <合成表格> --format csv|xlsx [--sheet <工作表>] [--json]',
    '  testops product-review worker [--probe] [--json]',
    '  testops product-review openapi-response <接口文档> <响应样本.json> --format json|yaml --method <方法> --operation <路径> --status <状态码> [--json]',
    '  testops product-review openapi <接口文档> --format json|yaml --source <标识> [--json]',
    '  testops product-review defensive-design <离线资料.json> [--json]',
    '  testops product-review uat-preview <人工验收材料.json> [--json]',
    '  testops product-review defensive-samples <合成样本.json> [--json]',
    '工程入口不调度正式运行、不授予权限。仅 api-lab 自建固定回环服务并只发出 GET，其余入口不联网。',
].join('\n') + '\n';
export function runProductReview(argv, io, signal) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, strict: true,
            options: { method: { type: 'string' }, operation: { type: 'string' }, status: { type: 'string' }, 'synthetic-only': { type: 'boolean' }, sheet: { type: 'string' }, format: { type: 'string' }, source: { type: 'string' }, probe: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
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
    if ((args.values.source !== undefined && command !== 'openapi') ||
        (usesDocument && command !== 'openapi' && command !== 'api-dataset' && command !== 'openapi-response') ||
        ((args.values.method || args.values.operation || args.values.status) && command !== 'openapi-response') ||
        (args.values.sheet !== undefined && command !== 'api-dataset') ||
        (args.values.probe && command !== 'worker') ||
        (args.values['synthetic-only'] && command !== 'api-lab')) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (command === 'api-lab') {
        const mode = args.positionals[2];
        if (!args.values['synthetic-only'] || args.positionals.length !== 3 ||
            (input !== 'workorders' && input !== 'rooms') ||
            (mode !== 'normal' && mode !== 'fault' && mode !== 'recovery')) {
            io.stderr(help);
            return ExitCode.Usage;
        }
        return import('../../adapters/http-api/owned-read-workflow.js').then(async ({ runOwnedReadWorkflow }) => {
            try {
                const result = await runOwnedReadWorkflow(input, mode, signal);
                emit({ ...result, qualityGate: 'not-assessed' });
                return result.results.every(x => x.status === 'Passed') ? ExitCode.Success : ExitCode.Failure;
            }
            catch {
                emit({ outcome: 'engineering-run-failed', formalRunId: null, qualityGate: 'not-assessed' });
                return ExitCode.Failure;
            }
        });
    }
    if (command === 'web-graph' && input && args.positionals.length === 2) {
        return import('../../core/project-explorer/observed-transition-graph.js').then(({ buildObservedTransitionGraph }) => {
            try {
                emit(buildObservedTransitionGraph(readReviewFile(input, 65536)));
                return ExitCode.Success;
            }
            catch {
                emit({ outcome: 'invalid-observations', executionAuthorized: false });
                return ExitCode.Failure;
            }
        });
    }
    if (command === 'cache-policy' && input && args.positionals.length === 2) {
        return import('../../core/defensive-review/cache-policy.js').then(({ evaluateDefensiveCachePolicy }) => {
            try {
                const raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(readReviewFile(input, 4096)));
                if (!raw || typeof raw !== 'object' || Array.isArray(raw) || Object.keys(raw).sort().join(' ') !== 'cacheControl classification')
                    throw Error('invalid-policy-input');
                const value = raw;
                const result = evaluateDefensiveCachePolicy(value.classification, value.cacheControl);
                emit(result);
                return result.verdict === 'conforms' ? ExitCode.Success : ExitCode.Failure;
            }
            catch {
                emit({ outcome: 'invalid-policy-input', formalEvidence: false });
                return ExitCode.Failure;
            }
        });
    }
    if (command === 'web-draft' && input && args.positionals.length === 2) {
        return import('../../core/project-explorer/semantic-snapshot-draft.js').then(({ buildSemanticSnapshotDraft }) => {
            try {
                emit(buildSemanticSnapshotDraft(readReviewFile(input, 65536)));
                return ExitCode.Success;
            }
            catch {
                emit({ outcome: 'invalid-snapshot', executionAuthorized: false });
                return ExitCode.Failure;
            }
        });
    }
    const policy = args.positionals[2];
    if (command === 'asset-policy' && input && policy && args.positionals.length === 3) {
        return import('../../core/defensive-review/asset-policy-audit.js').then(({ reviewOfflineAssetPolicy }) => {
            try {
                emit(reviewOfflineAssetPolicy(readReviewFile(input, 1024 * 1024), readReviewFile(policy, 4096)));
                return ExitCode.Success;
            }
            catch {
                emit({ outcome: 'invalid-policy-input', formalEvidence: false });
                return ExitCode.Failure;
            }
        });
    }
    if (command === 'resource-task' && args.positionals.length === 1) {
        return import('../../adapters/browser-worker/resource-task.js').then(async ({ runFixedResourceTask }) => {
            try {
                const result = await runFixedResourceTask(signal);
                emit({ ...result, scope: 'fixed-engineering-only' });
                return ExitCode.Success;
            }
            catch {
                emit({ outcome: 'resource-task-failed', formalReady: false });
                return ExitCode.Failure;
            }
        });
    }
    if (command === 'defensive-cases' && input && args.positionals.length === 2) {
        return import('../../core/defensive-review/native-case-drafts.js').then(({ buildDefensiveCaseDrafts }) => {
            try {
                emit(buildDefensiveCaseDrafts(readReviewFile(input, 16384), new Date().toISOString()));
                return ExitCode.Success;
            }
            catch {
                emit({ outcome: 'invalid-input', formalExecution: 'not-run', formalEvidence: false });
                return ExitCode.Failure;
            }
        });
    }
    if (command === 'api-dataset' && input && args.positionals.length === 2) {
        const { format, sheet } = args.values;
        if (format !== 'csv' && format !== 'xlsx' || (format === 'csv' && sheet !== undefined)
            || (format === 'xlsx' && (!sheet || sheet.length > 128))) {
            io.stderr(help);
            return ExitCode.Usage;
        }
        return import('../../adapters/spreadsheet-xlsx/api-table-dataset.js').then(({ readApiDataset }) => {
            try {
                emit(readApiDataset(readReviewFile(input, 4 * 1024 * 1024), format, sheet));
                return ExitCode.Success;
            }
            catch {
                emit({ outcome: 'invalid-or-unavailable-dataset', executionAuthorized: false });
                return ExitCode.Failure;
            }
        });
    }
    if (command === 'openapi-response' && input && policy && args.positionals.length === 3) {
        const { format, method, operation, status } = args.values;
        if ((format !== 'json' && format !== 'yaml') || !method || !operation || !status) {
            io.stderr(help);
            return ExitCode.Usage;
        }
        return import('../../core/generation/openapi-draft-import.js').then(({ checkOpenApiResponseSample }) => {
            try {
                const result = checkOpenApiResponseSample(readReviewFile(input, 1024 * 1024), format, { path: operation, method, status }, readReviewFile(policy, 65536));
                emit(result);
                return result.status === 'match' ? ExitCode.Success : ExitCode.Failure;
            }
            catch {
                emit({ outcome: 'invalid-offline-response-input', formalEvidence: false });
                return ExitCode.Failure;
            }
        });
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
