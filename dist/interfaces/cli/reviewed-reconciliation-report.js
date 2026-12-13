import { parseAssetBytes } from '../../core/assets/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { readReviewedReconciliationReport } from '../service/reviewed-batch-reconciliation.js';
import { loadReviewFile } from './review-bundle.js';
export async function runReviewedReconciliationReport(args, io) {
    const [file, batchKey, reviewKey] = args;
    if (args.length !== 3 || !file || !batchKey || !reviewKey) {
        io.stderr('用法：testops reviewed-batch reconciliation-report <只读对账定位文件> <批次审核公钥> <补登审核公钥>\n');
        return ExitCode.Usage;
    }
    try {
        const p = parseAssetBytes(loadReviewFile(file, 8192), 'reconciliation-location.json', 'json');
        if (!p.ok || !p.value || typeof p.value !== 'object' || Array.isArray(p.value))
            throw Error('bad-locator');
        const m = p.value;
        if (Object.keys(m).sort().join(',') !== 'batchId,batchReviewerId,directory,expectedHead,ledgerRoot,repairReviewerId,runId,version' ||
            m.version !== 1 || typeof m.directory !== 'string' || typeof m.ledgerRoot !== 'string' || typeof m.batchId !== 'string' || typeof m.runId !== 'string' ||
            typeof m.batchReviewerId !== 'string' || typeof m.repairReviewerId !== 'string' || typeof m.expectedHead !== 'string' ||
            !/^sha256:[a-f0-9]{64}$/u.test(m.expectedHead))
            throw Error('bad-locator');
        const report = await readReviewedReconciliationReport({ directory: m.directory, ledgerRoot: m.ledgerRoot, batchId: m.batchId,
            runId: m.runId, expectedHead: m.expectedHead, trust: { reviewerId: m.batchReviewerId, publicKeyPem: loadReviewFile(batchKey, 1024).toString('utf8') } }, { reviewerId: m.repairReviewerId, publicKeyPem: loadReviewFile(reviewKey, 1024).toString('utf8') });
        io.stdout(JSON.stringify(report) + '\n');
        return ExitCode.Success;
    }
    catch {
        io.stderr('未能独立确认已有人工补登记录。未写入或重跑。\n');
        return ExitCode.Failure;
    }
}
