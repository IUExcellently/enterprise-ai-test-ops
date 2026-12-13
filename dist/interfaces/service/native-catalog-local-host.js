import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { canonicalJson } from '../../core/assets/index.js';
import { readReviewFile } from '../cli/review-bundle.js';
import { prepareRegisteredCatalog } from '../../adapters/http-api/registered-catalog-http.js';
import { publishApiRuntimeEndpoint } from './native-api-local-host.js';
import { executeNativeCatalogApi, prepareNativeCatalogApi, verifyNativeCatalogApi } from './native-catalog-api.js';
import { readNativeApiClosure } from './native-api-readback.js';
import { startRegisteredLocalRuntime } from './reviewed-runtime.js';
/** 同一私有消费者协议；普通消费者只获得端点，不能改目录、地址、签署、公钥或报告内容。 */
export async function startNativeCatalogLocalHost(options) {
    const scope = { ...options.scope }, trust = { ...options.trust }, signatures = { ...options.signatures }, original = Buffer.from(options.catalogBytes);
    verifyNativeCatalogApi(scope, trust, signatures, original);
    const prepared = prepareNativeCatalogApi(scope, trust, original);
    const catalog = prepareRegisteredCatalog(original);
    const approvalDigest = 'sha256:' + createHash('sha256').update(prepared.run).update(prepared.evidence).digest('hex');
    const service = await startRegisteredLocalRuntime({
        directory: options.directory, taskId: options.taskId, ttlMs: options.ttlMs ?? 120_000, expiresAtMs: Date.parse(scope.notAfter),
        identity: { runId: scope.runId, taskId: options.taskId, approvalDigest },
        execute: async () => {
            const result = await executeNativeCatalogApi(scope, trust, signatures, original);
            if (result.status !== 'completed' || result.dir !== join(scope.runsDirectory, scope.runId))
                throw Error('native-catalog-incomplete');
            const exact = (receipt, object) => receipt.equals(Buffer.from(canonicalJson(object) + '\n'));
            const hash = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
            if (!exact(readReviewFile(join(result.dir, 'approval-binding.txt'), 32768), { run: prepared.run.toString(), evidence: prepared.evidence.toString(), signatures }) ||
                !exact(readReviewFile(join(scope.ledgerDirectory, 'registered-catalog-api-' + scope.nonce + '.used'), 2048), { runId: scope.runId, run: hash(prepared.run), evidence: hash(prepared.evidence) }))
                throw Error('native-catalog-receipt-invalid');
            const { assessment: a, row } = readNativeApiClosure(result.dir, scope.runId, scope.caseId, catalog);
            if (!((row.status === 'Passed' && a.gate.outcome === 'passed') || (row.status === 'Failed' && a.gate.outcome === 'blocked')))
                throw Error('native-catalog-incomplete');
            return { state: 'completed', runId: scope.runId, status: row.status, gate: a.gate.outcome };
        },
    });
    return publishApiRuntimeEndpoint(options.directory, service);
}
