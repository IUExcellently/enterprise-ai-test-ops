import { ExitCode } from '../../shared/exit-codes.js';
import { inspectReviewedHostReadiness } from '../service/reviewed-foreground-host.js';
import { loadReviewFile } from './review-bundle.js';
export const HOST_READINESS_USAGE = 'host-readiness <托管配置> <独立摘要> <独立批次公钥> <批号>';
/** 不加载项目模块，不签名，不发布消费者接入信息。阻断时退出码为 1。 */
export function runReviewedHostReadiness(args, io) {
    const [config, digest, key, batchId] = args;
    if (args.length !== 4 || !config || !digest || !key || !batchId || !/^sha256:[a-f0-9]{64}$/u.test(digest) ||
        !/^[a-z0-9][a-z0-9_-]{0,95}$/u.test(batchId)) {
        io.stderr('用法：testops reviewed-batch ' + HOST_READINESS_USAGE + '\n');
        return ExitCode.Usage;
    }
    try {
        const result = inspectReviewedHostReadiness(config, digest, { reviewerId: 'preflight-only', publicKeyPem: loadReviewFile(key, 1024).toString('utf8') }, batchId);
        io.stdout(JSON.stringify(result) + '\n');
        return result.status === 'ready-for-registration' ? ExitCode.Success : ExitCode.Failure;
    }
    catch {
        io.stderr('配置、独立公钥或目录无法核验；没有登记批次。\n');
        return ExitCode.Failure;
    }
}
