import { closeSync, fsyncSync, lstatSync, openSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, isAbsolute } from 'node:path';
import { digestTableBytes } from '../../core/table-intake/review.js';
import { loadReviewFile } from '../cli/review-bundle.js';
import { inspectForegroundHostConfig } from './reviewed-foreground-host.js';
export { inspectForegroundHostConfig, inspectReviewedHostReadiness, startReviewedForegroundHost } from './reviewed-foreground-host.js';
export { callReviewedBatchService } from './reviewed-batch-service.js';
export { inspectProvisionedDeployment } from './reviewed-deployment.js';
export { prepareReviewedDispatchBatch } from '../cli/reviewed-dispatch-batch.js';
export { inspectReviewedBatchRecovery, recordReviewedBatchRecovery, readReviewedBatchHandoff } from './reviewed-batch-reconciliation.js';
function stagePath(root, digest) {
    const s = lstatSync(root);
    if (!/^sha256:[a-f0-9]{64}$/u.test(digest) || !s.isDirectory() || s.uid !== process.getuid?.() ||
        (s.mode & 0o777) !== 0o700 || realpathSync.native(root) !== root)
        throw Error('deployment-stage-denied');
    return join(root, digest.slice(7) + '.json');
}
function contains(a, b) { const r = relative(a, b); return !r || (!isAbsolute(r) && r !== '..' && !r.startsWith('../')); }
/** 部署阶段仅冻结经外部摘要确认的私有配置，不复制令牌、任务或账本，不启动服务。 */
export function stageReviewedHostConfig(root, source, digest) {
    const target = stagePath(root, digest), cfg = inspectForegroundHostConfig(source, digest);
    if ([cfg.directory, cfg.ledgerRoot].some(p => contains(root, p) || contains(p, root)))
        throw Error('deployment-stage-overlap');
    const bytes = loadReviewFile(source, 4096);
    if (digestTableBytes(bytes) !== digest)
        throw Error('deployment-source-drift');
    let fd;
    try {
        fd = openSync(target, 'wx', 0o600);
    }
    catch (e) {
        if (!(e instanceof Error && 'code' in e && e.code === 'EEXIST'))
            throw e;
        inspectForegroundHostConfig(target, digest);
        return { path: target, digest, created: false };
    }
    try {
        writeFileSync(fd, bytes);
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
    const dir = openSync(root, 'r');
    try {
        fsyncSync(dir);
    }
    finally {
        closeSync(dir);
    }
    inspectForegroundHostConfig(target, digest);
    return { path: target, digest, created: true };
}
/** 切换或回滚选取已验证的配置路径；旧服务须先优雅停止，既有批次不能由新配置重放。 */
export function selectReviewedHostRevision(root, digest) {
    const path = stagePath(root, digest);
    inspectForegroundHostConfig(path, digest);
    return { path, digest, started: false, productionTrustEstablished: false };
}
export { prepareV6CatalogReview, preflightReviewedV6Catalog } from '../../core/project-explorer/reviewed-v6-catalog.js';
