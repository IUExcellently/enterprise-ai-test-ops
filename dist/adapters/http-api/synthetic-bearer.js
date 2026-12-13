import { createIndependentReadTransport } from './independent-read.js';
export const syntheticBearerOperation = Object.freeze({ id: 'auth-status', method: 'GET', path: '/synthetic/auth-status', response: 'json' });
export function prepareSyntheticBearerScope(options) {
    const { origin, caPem, taskId, secretRef, signal } = options, timeoutMs = options.timeoutMs ?? 5000;
    if (!/^https:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/u.test(origin) ||
        typeof taskId !== 'string' || typeof secretRef !== 'string' || /[\r\n]/u.test(taskId + secretRef) ||
        !/^[A-Za-z0-9_-]{1,96}$/u.test(taskId) || !/^synthetic-ref-[a-z0-9-]{1,48}$/u.test(secretRef) ||
        !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 5000)
        throw Error('synthetic-bearer:scope');
    createIndependentReadTransport({ origin, caPem, operations: [syntheticBearerOperation], maxRequests: 1, maxBytes: 512,
        timeoutMs, ...(signal ? { signal } : {}) });
    return Object.freeze({ origin, taskId, secretRef, operation: syntheticBearerOperation.id });
}
export async function readSyntheticBearer(options, resolve) {
    const binding = prepareSyntheticBearerScope(options);
    const { origin, caPem, signal } = options, timeoutMs = options.timeoutMs ?? 5000;
    if (typeof resolve !== 'function')
        throw Error('synthetic-bearer:scope');
    const transport = createIndependentReadTransport({ origin, caPem, operations: [syntheticBearerOperation], maxRequests: 1, maxBytes: 512,
        timeoutMs, ...(signal ? { signal } : {}) }, { origin, operation: 'auth-status', syntheticBearer: () => resolve(binding) });
    const r = await transport.read('auth-status');
    return { status: r.status, accepted: r.json.accepted };
}
