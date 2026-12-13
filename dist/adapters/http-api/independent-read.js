import { request as requestHttp } from 'node:http';
import { request as requestHttps } from 'node:https';
import { TextDecoder } from 'node:util';
const deny = (code) => new Error('independent-read:' + code);
const bounded = (n, max) => Number.isSafeInteger(n) && n >= 1 && n <= max;
/** 仅由受信宿主构造，调用方只能选目录 ID；不签发许可、不创建被测服务。 */
export function createIndependentReadTransport(config, privateAuth) {
    const { origin, maxRequests, maxBytes, timeoutMs, caPem } = config;
    const m = /^(https?):\/\/127\.0\.0\.1:([1-9][0-9]{0,4})$/.exec(origin);
    if (!m || m[0] !== origin || !bounded(Number(m[2]), 65535) || Number(m[2]) < 1024 ||
        !bounded(maxRequests, 64) || !bounded(maxBytes, 1024 * 1024) || !bounded(timeoutMs, 30_000))
        throw deny('config');
    const tls = m[1] === 'https', port = Number(m[2]);
    if (tls ? typeof caPem !== 'string' || !caPem.startsWith('-----BEGIN CERTIFICATE-----') || caPem.length > 65536 : caPem !== undefined)
        throw deny('ca');
    const isCatalogArray = (value) => Array.isArray(value);
    if (!isCatalogArray(config.operations) || !bounded(config.operations.length, 64))
        throw deny('catalog');
    const operations = new Map();
    for (const item of config.operations) {
        if (!item || typeof item.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(item.id) ||
            operations.has(item.id) || !['GET', 'HEAD'].includes(item.method) ||
            typeof item.path !== 'string' || item.path.length > 512 || !/^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)?$/.test(item.path) ||
            /[\r\n]/.test(item.id + item.path) || (item.response !== undefined && !['headers-only', 'json'].includes(item.response)) ||
            (item.method === 'HEAD' && item.response === 'json'))
            throw deny('operation');
        operations.set(item.id, { ...item });
    }
    // 认证能力只由宿主以私有函数注入，不能通过序列化配置创建。首版仅支持一个无副作用的合成操作。
    const auth = privateAuth ? { ...privateAuth } : undefined;
    if (auth) {
        const op = operations.get('auth-status');
        if (!tls || auth.origin !== origin || auth.operation !== 'auth-status' || typeof auth.syntheticBearer !== 'function' ||
            maxRequests !== 1 || operations.size !== 1 || op?.method !== 'GET' || op.path !== '/synthetic/auth-status' || op.response !== 'json')
            throw deny('auth-scope');
    }
    let remaining = maxRequests, available = maxBytes, expires = 0, stopped = false, busy = false;
    return { async read(id, stepSignal) {
            const op = operations.get(id);
            const signals = [config.signal, stepSignal].filter((s) => s !== undefined);
            const signal = signals.length ? AbortSignal.any(signals) : undefined;
            if (signal?.aborted) {
                stopped = true;
                throw deny('cancelled');
            }
            if (!op || stopped || busy || remaining <= 0)
                throw deny('admission');
            if (!expires)
                expires = performance.now() + timeoutMs;
            const time = Math.ceil(expires - performance.now());
            if (time <= 0)
                throw deny('timeout');
            remaining--;
            busy = true;
            try {
                return await new Promise((resolve, reject) => {
                    const headersOnly = op.method === 'HEAD' || op.response === 'headers-only';
                    let credential = {};
                    if (auth) {
                        let raw;
                        try {
                            raw = auth.syntheticBearer();
                        }
                        catch {
                            throw deny('credential-unavailable');
                        }
                        if (typeof raw !== 'string' || raw.length !== 42 || !/^synthetic-[0-9a-f]{32}$/u.test(raw))
                            throw deny('credential-unavailable');
                        credential = { authorization: 'Bearer ' + raw };
                    }
                    const req = (tls ? requestHttps : requestHttp)({ hostname: '127.0.0.1', port, family: 4, path: op.path, method: op.method,
                        ...(signal ? { signal } : {}), agent: false, maxHeaderSize: 8192, headers: { ...credential, accept: headersOnly ? '*/*' : 'application/json', 'accept-encoding': 'identity' },
                        ...(tls ? { ca: caPem, rejectUnauthorized: true, minVersion: 'TLSv1.2' } : {}) });
                    const fail = (code) => { reject(deny(code)); req.destroy(); };
                    const timer = setTimeout(() => fail('timeout'), time);
                    req.once('close', () => clearTimeout(timer));
                    req.once('error', () => fail(signal?.aborted ? 'cancelled' : 'connection'));
                    req.once('upgrade', (_res, sock) => { sock.destroy(); fail('upgrade'); });
                    req.once('response', res => {
                        const socket = res.socket;
                        if (socket.remoteAddress !== '127.0.0.1' || socket.remotePort !== port)
                            return fail('peer');
                        const status = res.statusCode ?? 0;
                        if (status < 200 || (status >= 300 && status < 400))
                            return fail('status');
                        const values = res.headersDistinct['cache-control'] ?? [];
                        if (values.length > 1 || (values[0]?.length ?? 0) > 512)
                            return fail('header');
                        if (!headersOnly && (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(res.headers['content-type'] ?? '') ||
                            (res.headers['content-encoding'] ?? 'identity') !== 'identity'))
                            return fail('media');
                        let bytes = 0;
                        const parts = [];
                        res.on('error', () => fail('response'));
                        res.on('aborted', () => fail('response'));
                        res.on('data', (chunk) => {
                            if (chunk.length > available)
                                return fail('bytes');
                            available -= chunk.length;
                            bytes += chunk.length;
                            if (!headersOnly)
                                parts.push(chunk);
                        });
                        res.once('end', () => {
                            if (!res.complete)
                                return fail('response');
                            try {
                                const json = headersOnly ? null : JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(parts)));
                                // 认证路径不向调用者回传原始标头、正文或未声明字段，避免服务回显凭证进入结果。
                                if (auth) {
                                    if (!json || typeof json !== 'object' || Array.isArray(json) || Object.keys(json).length !== 1 ||
                                        !Object.hasOwn(json, 'accepted') || typeof json.accepted !== 'boolean')
                                        return fail('auth-response');
                                    return resolve({ status, cacheControl: null, json: { accepted: json.accepted }, bytes });
                                }
                                resolve({ status, cacheControl: values[0] ?? null, json, bytes });
                            }
                            catch {
                                fail('json');
                            }
                        });
                    });
                    req.once('socket', socket => socket.once('connect', () => {
                        if (socket.remoteAddress !== '127.0.0.1' || socket.remotePort !== port)
                            fail('peer');
                    }));
                    req.end();
                });
            }
            catch (err) {
                stopped = true;
                if (err instanceof Error && err.message.startsWith('independent-read:'))
                    throw err;
                throw deny('connection');
            }
            finally {
                busy = false;
            }
        } };
}
