import { closeSync, fsyncSync, lstatSync, openSync, opendirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { parseAssetBytes } from '../../core/assets/index.js';
import { digestTableBytes } from '../../core/table-intake/review.js';
import { loadReviewFile } from '../cli/review-bundle.js';
import { startReviewedBatchService } from './reviewed-batch-service.js';
const deny = () => { throw Error('trusted-foreground-host-denied'); };
function owned(path, directory) {
    const st = lstatSync(path);
    if (realpathSync.native(path) !== path || st.uid !== process.getuid?.() || (st.mode & 0o777) !== (directory ? 0o700 : 0o600) ||
        !(directory ? st.isDirectory() : st.isFile() && st.nlink === 1))
        return deny();
}
/** 配置只定位本地运行目录。摘要与批次审核公钥由托管者独立传入，不能从任务文件自举。 */
export function inspectForegroundHostConfig(path, expectedDigest) {
    owned(dirname(path), true);
    owned(path, false);
    const bytes = loadReviewFile(path, 4096);
    if (digestTableBytes(bytes) !== expectedDigest)
        return deny();
    const parsed = parseAssetBytes(bytes, 'host.json', 'json'), o = parsed.ok ? parsed.value : null;
    if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).sort().join(',') !== 'batchReviewerDigest,directory,ledgerRoot,ttlMs,version')
        return deny();
    const c = o;
    if (c.version !== 1 || typeof c.directory !== 'string' || typeof c.ledgerRoot !== 'string' || typeof c.batchReviewerDigest !== 'string' ||
        !/^sha256:[a-f0-9]{64}$/u.test(c.batchReviewerDigest) || typeof c.ttlMs !== 'number' || !Number.isSafeInteger(c.ttlMs) || c.ttlMs < 1 || c.ttlMs > 900000)
        return deny();
    owned(c.directory, true);
    owned(c.ledgerRoot, true);
    if ([c.directory, c.ledgerRoot].some((p, i, a) => p === a[1 - i] || p.startsWith(a[1 - i] + '/')))
        return deny();
    return { directory: c.directory, ledgerRoot: c.ledgerRoot, ttlMs: c.ttlMs, batchReviewerDigest: c.batchReviewerDigest };
}
import { explicitScopePublicTrust } from '../../core/project-scope-review/detached.js';
/** 托管者只读预检；只观察第一个目录项是否存在，不读取账本、密钥或消费者令牌。 */
export function inspectReviewedHostReadiness(path, expectedDigest, trust, batchId) {
    const config = inspectForegroundHostConfig(path, expectedDigest);
    if (!/^[a-z0-9][a-z0-9_-]{0,95}$/u.test(batchId))
        return deny();
    const publicKey = explicitScopePublicTrust(trust).key.export({ format: 'der', type: 'spki' });
    const reviewerMatches = digestTableBytes(publicKey) === config.batchReviewerDigest;
    const directory = opendirSync(config.directory);
    let empty;
    try {
        empty = directory.readSync() === null;
    }
    finally {
        directory.closeSync();
    }
    const alreadyRegistered = lstatSync(join(config.ledgerRoot, 'registered-' + batchId + '.json'), { throwIfNoEntry: false }) !== undefined;
    const socketPathFits = Buffer.byteLength(join(config.directory, 'batch.sock')) <= 100;
    const ready = reviewerMatches && empty && !alreadyRegistered && socketPathFits;
    return { version: 1, status: ready ? 'ready-for-registration' : 'blocked',
        reviewerMatches, directoryEmpty: empty, alreadyRegistered, socketPathFits, executionAuthorized: false,
        changedSystem: false, productionTrustEstablished: false };
}
/** 只接受宿主从独立审核链重建的活对象，不接受模块路径、脚本、项目 JSON 或自行声明的任务。登记不执行。 */
export async function startReviewedForegroundHost(path, expectedDigest, task) {
    const config = inspectForegroundHostConfig(path, expectedDigest);
    if (inspectReviewedHostReadiness(path, expectedDigest, task.trust, task.batch.batchId).status !== 'ready-for-registration')
        return deny();
    const service = await startReviewedBatchService({ ...task, ...config });
    const endpoint = join(config.directory, 'endpoint.json');
    try {
        const fd = openSync(endpoint, 'wx', 0o600);
        try {
            writeFileSync(fd, JSON.stringify({ version: 1, socketPath: service.socketPath, batchId: service.batchId, token: service.token }) + '\n');
            fsyncSync(fd);
        }
        finally {
            closeSync(fd);
        }
        const dir = openSync(config.directory, 'r');
        try {
            fsyncSync(dir);
        }
        finally {
            closeSync(dir);
        }
    }
    catch (e) {
        await service.close();
        throw e;
    }
    return { batchId: service.batchId, endpoint, stop: service.close };
}
