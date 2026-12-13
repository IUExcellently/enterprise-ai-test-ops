import { createIndependentReadTransport } from './independent-read.js';
import { evaluateDefensiveCachePolicy } from '../../core/defensive-review/cache-policy.js';
/** 固定资源只含无价值的合成数据；分类与预期来自控制策略，而非服务响应。 */
export const defensiveCacheOperation = Object.freeze({
    id: 'cache', method: 'GET', path: '/synthetic/cache-policy',
});
/** 只投影状态与有限原因。传输错误、非预期资源响应不能算作已验证缓存策略。 */
export async function observeDefensiveCacheRuntime(read) {
    const outcome = (httpStatus, status, first, firstReason, second, secondReason) => ({
        control: 'cache.no-store', resolvedResponses: httpStatus === null ? 0 : 1, status, httpStatus,
        assertions: [{ id: 'http.status', status: first, reason: firstReason },
            { id: 'cache.no-store', status: second, reason: secondReason }],
    });
    let response;
    try {
        response = await read(defensiveCacheOperation);
    }
    catch {
        return outcome(null, 'Blocked', 'Blocked', 'transport-unavailable', 'Blocked', 'no-response');
    }
    if (!response || !Number.isInteger(response.status) || response.status < 100 || response.status > 599) {
        return outcome(null, 'Blocked', 'Blocked', 'invalid-status', 'Blocked', 'no-response');
    }
    if (response.status !== 200) {
        return outcome(response.status, 'Failed', 'Failed', 'unexpected-status', 'Blocked', 'unexpected-resource');
    }
    if (response.cacheControl === null) {
        return outcome(200, 'Failed', 'Passed', 'expected-status', 'Failed', 'missing-required-header');
    }
    const result = evaluateDefensiveCachePolicy('sensitive', response.cacheControl);
    const status = result.verdict === 'conforms' ? 'Passed' : result.verdict === 'violates' ? 'Failed' : 'Blocked';
    return outcome(200, status, 'Passed', 'expected-status', status, result.reason);
}
/** origin 只能由受信宿主从独立合成服务登记中取得。这里不接收消费者 URL 或凭证。 */
export function readRegisteredDefensiveCache(origin, options = {}) {
    // 固定的无敏感数据夹具仅改变缓存元数据；不访问其他路径，不探索或重试。
    const timeoutMs = options.timeoutMs ?? 5000;
    if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5000)
        throw new Error('cache-runtime:invalid-timeout');
    const transport = createIndependentReadTransport({ origin, operations: [
            { ...defensiveCacheOperation, response: 'headers-only' },
        ], maxRequests: 1, maxBytes: 2048, timeoutMs,
        ...(options.caPem === undefined ? {} : { caPem: options.caPem }),
        ...(options.signal === undefined ? {} : { signal: options.signal }) });
    return observeDefensiveCacheRuntime(operation => transport.read(operation.id));
}
