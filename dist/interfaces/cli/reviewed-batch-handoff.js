import { parseAssetBytes } from '../../core/assets/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { readReviewedBatchHandoff } from '../service/reviewed-batch-reconciliation.js';
import { loadReviewFile } from './review-bundle.js';
/** 独立公钥由受信操作员提供；定位文件不能指定或内嵌公钥。 */
export async function runReviewedBatchHandoff(args, io) {
    const [path, batchKey, repairKey] = args;
    if (!path || !batchKey || args.length > 3) {
        io.stderr('用法：handoff-report <交接定位文件> <批次公钥> [补登公钥]\n');
        return ExitCode.Usage;
    }
    try {
        const p = parseAssetBytes(loadReviewFile(path, 8192), 'locator.json', 'json');
        const m = p.ok ? p.value : null;
        if (!m || typeof m !== 'object' || Array.isArray(m))
            throw Error();
        const v = m;
        if (Object.keys(v).sort().join(',') !== 'batchId,batchReviewerId,directory,expectedHead,ledgerRoot,repairReviewerId,version' ||
            v.version !== 1 || typeof v.directory !== 'string' || typeof v.ledgerRoot !== 'string' || typeof v.batchId !== 'string' ||
            !(v.expectedHead === null || typeof v.expectedHead === 'string' && /^sha256:[a-f0-9]{64}$/u.test(v.expectedHead)) ||
            typeof v.batchReviewerId !== 'string' || (repairKey ? typeof v.repairReviewerId !== 'string' : v.repairReviewerId !== null))
            throw Error();
        const trust = { reviewerId: v.batchReviewerId, publicKeyPem: loadReviewFile(batchKey, 1024).toString('utf8') };
        const repair = repairKey && typeof v.repairReviewerId === 'string' ? { reviewerId: v.repairReviewerId, publicKeyPem: loadReviewFile(repairKey, 1024).toString('utf8') } : undefined;
        const r = await readReviewedBatchHandoff({ directory: v.directory, ledgerRoot: v.ledgerRoot, batchId: v.batchId, expectedHead: v.expectedHead, trust }, repair);
        io.stdout(JSON.stringify(r) + '\n');
        return ExitCode.Success;
    }
    catch {
        io.stderr('交接报告核验失败；未改变账本、门禁或执行状态。\n');
        return ExitCode.Failure;
    }
}
