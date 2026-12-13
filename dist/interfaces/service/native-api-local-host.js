import { createHash } from 'node:crypto';
import { closeSync, fsyncSync, openSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readNativeApiClosure } from './native-api-readback.js';
import { executeNativeOwnedApi, prepareNativeOwnedApi, verifyNativeOwnedApi } from './native-owned-api.js';
import { startRegisteredLocalRuntime } from './reviewed-runtime.js';
function readActualResult(dir, scope) {
    const { assessment: a, row } = readNativeApiClosure(dir, scope.runId, scope.caseId);
    if (!((row.status === 'Passed' && a.gate.outcome === 'passed') || (row.status === 'Failed' && a.gate.outcome === 'blocked')))
        throw Error('native-api-closure-rejected');
    return { state: 'completed', runId: scope.runId, gate: a.gate.outcome, status: row.status };
}
/** 宿主预置两名审核人及公钥；套接字消费者不能上传审批、工作流、目标、参数或运行结果。 */
export async function startNativeApiLocalHost(options) {
    const scope = { ...options.scope }, trust = { ...options.trust }, signatures = { ...options.signatures };
    verifyNativeOwnedApi(scope, trust, signatures);
    const prepared = prepareNativeOwnedApi(scope, trust);
    const approvalDigest = 'sha256:' + createHash('sha256').update(prepared.run).update(prepared.evidence).digest('hex');
    const service = await startRegisteredLocalRuntime({
        directory: options.directory, taskId: options.taskId, ttlMs: options.ttlMs ?? 120_000, expiresAtMs: Date.parse(scope.notAfter),
        identity: { runId: scope.runId, taskId: options.taskId, approvalDigest },
        execute: async () => {
            const result = await executeNativeOwnedApi(scope, trust, signatures);
            if (result.status !== 'completed' || result.dir !== join(scope.runsDirectory, scope.runId))
                throw Error('native-api-incomplete');
            return readActualResult(result.dir, scope);
        },
    });
    return publishApiRuntimeEndpoint(options.directory, service);
}
/** 本机信任活动只向消费者发布私有令牌；不添加审批和任务创建选项。 */
export async function publishApiRuntimeEndpoint(directoryPath, service) {
    const endpoint = join(directoryPath, 'endpoint.json');
    try {
        const file = openSync(endpoint, 'wx', 0o600);
        try {
            writeFileSync(file, JSON.stringify({ version: 1, socketPath: service.socketPath, taskId: service.taskId, token: service.token }) + '\n');
            fsyncSync(file);
        }
        finally {
            closeSync(file);
        }
        const directory = openSync(directoryPath, 'r');
        try {
            fsyncSync(directory);
        }
        finally {
            closeSync(directory);
        }
    }
    catch (e) {
        await service.close();
        throw e;
    }
    return { endpoint, taskId: service.taskId, close: service.close };
}
