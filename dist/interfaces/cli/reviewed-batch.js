import { writeFileSync } from 'node:fs';
import { encodeReviewedBatchReport, validateReviewedBatchReport } from '../../core/table-batch-results/reviewed-dispatch-report.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { callReviewedBatchService } from '../service/reviewed-batch-service.js';
import { inspectForegroundHostConfig } from '../service/reviewed-foreground-host.js';
import { inspectDeploymentBoundary } from '../service/reviewed-deployment.js';
const HELP = '用法：testops reviewed-batch health|submit|status|report <托管方提供的私有接入凭据.json>\n可用 report <凭据> --out <新文件> 导出供 reviewed-batch-report 使用的原始快照。\n可用 deployment-check <服务目录> <声明的客户端 UID> 进行只读部署预检。\n可用 host-preflight <托管配置> <独立给定摘要> 只读检查配置。\n可用 host-readiness <托管配置> <独立摘要> <独立批次公钥> <批号> 在登记前检查目录、公钥及批号。\n可用 reconciliation-report <定位文件> <批次公钥> <补登公钥> 只读核验既有补登。\n可用 handoff-report <定位文件> <批次公钥> [<补登公钥>] 只读呈现整个批次及对账。\n仅限已审核的固定合成批次；断开不得重发提交。\n';
const PRINT_BOUNDARY = { mode: 'same-uid-local-synthetic-service', productionTrustEstablished: false };
export async function runReviewedBatch(argv, io) {
    const [op, file, arg, out] = argv;
    if (argv.length === 1 && (op === '--help' || op === '-h')) {
        io.stdout(HELP);
        return ExitCode.Success;
    }
    if (op === 'host-readiness')
        return import('./reviewed-host-readiness.js').then(m => m.runReviewedHostReadiness(argv.slice(1), io));
    if (op === 'handoff-report')
        return import('./reviewed-batch-handoff.js').then(m => m.runReviewedBatchHandoff(argv.slice(1), io));
    if (op === 'reconciliation-report')
        return import('./reviewed-reconciliation-report.js').then(m => m.runReviewedReconciliationReport(argv.slice(1), io));
    if (op === 'host-preflight' && argv.length === 3 && file && arg && /^sha256:[a-f0-9]{64}$/u.test(arg)) {
        try {
            const view = inspectForegroundHostConfig(file, arg);
            io.stdout(JSON.stringify({ status: 'local-config-checked', ttlMs: view.ttlMs, serviceStarted: false, productionTrustEstablished: false }) + '\n');
            return ExitCode.Success;
        }
        catch {
            io.stderr('托管配置或独立摘要不符合要求。\n');
            return ExitCode.Failure;
        }
    }
    if (op === 'deployment-check' && argv.length === 3 && file && arg && /^(?:0|[1-9][0-9]{0,9})$/u.test(arg)) {
        try {
            io.stdout(JSON.stringify(inspectDeploymentBoundary({ serviceDirectory: file, clientUid: Number(arg) })) + '\n');
            return ExitCode.Failure;
        }
        catch {
            io.stderr('部署目录无法核验；没有执行任何系统改动。\n');
            return ExitCode.Failure;
        }
    }
    const exportFile = op === 'report' && argv.length === 4 && arg === '--out' && out ? out : undefined;
    if (!file || (!exportFile && argv.length !== 2) || (op !== 'health' && op !== 'submit' && op !== 'status' && op !== 'report')) {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    try {
        const result = await callReviewedBatchService(op, file);
        if (exportFile) {
            const snapshot = encodeReviewedBatchReport(validateReviewedBatchReport(result.report));
            if (snapshot.digest !== result.reportDigest)
                throw Error('batch-report-digest-mismatch');
            writeFileSync(exportFile, snapshot.bytes, { mode: 0o600, flag: 'wx' });
            io.stdout(JSON.stringify({ state: result.state, batchId: result.batchId, reportDigest: snapshot.digest, ...PRINT_BOUNDARY }) + '\n');
        }
        else
            io.stdout(JSON.stringify({ ...result, ...PRINT_BOUNDARY }) + '\n');
        return ExitCode.Success;
    }
    catch {
        io.stderr(op === 'submit' ? '提交未获确认。不要重发；请用 status 查询，失联时由托管方对账。\n' : '批次服务、报告或导出目标未通过核验。\n');
        return ExitCode.Failure;
    }
}
