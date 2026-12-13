import { ExitCode } from '../../shared/exit-codes.js';
import { callReviewedRuntime } from '../service/reviewed-runtime-client.js';
import { inspectReviewedRuntimeMarkers } from './reviewed-runtime-inspect.js';
export const REVIEWED_RUNTIME_HELP = '用法：testops reviewed-runtime health|submit|status <托管方提供的私有接入凭据.json>\n另可使用 reviewed-runtime inspect <服务目录> <原生 Run ID> <已独立核验 E 审批摘要> 只读检查本机受理现场。\n仅连接已启动并已登记任务的本机受信合成服务（Web 或限定只读 API）；不会建立信任、启动服务或签发许可。\n';
export async function runReviewedRuntime(argv, io) {
    if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
        io.stdout(REVIEWED_RUNTIME_HELP);
        return ExitCode.Success;
    }
    const [op, file, runId, approvalDigest] = argv;
    if (op === 'inspect' && argv.length === 4 && file && runId && approvalDigest) {
        try {
            io.stdout(JSON.stringify(inspectReviewedRuntimeMarkers(file, runId, approvalDigest)) + '\n');
            return ExitCode.Success;
        }
        catch {
            io.stderr('受理现场不匹配或不可核验。没有进行恢复或重跑。\n');
            return ExitCode.Failure;
        }
    }
    if (argv.length !== 2 || !file || (op !== 'health' && op !== 'submit' && op !== 'status')) {
        io.stderr(REVIEWED_RUNTIME_HELP);
        return ExitCode.Usage;
    }
    try {
        const result = await callReviewedRuntime(op, file);
        io.stdout(JSON.stringify({ ...result, mode: 'same-uid-local-synthetic-service', productionTrustEstablished: false }) + '\n');
        return result.ok ? ExitCode.Success : ExitCode.Failure;
    }
    catch {
        io.stderr('本机合成服务不可用，或请求结果未知。不要重发提交；请核对服务状态。\n');
        return ExitCode.Failure;
    }
}
