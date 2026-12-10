// 只供可信适配器启动。独立进程不是沙箱，调用方必须提前审核整个可执行边界。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { bookingOrigin, emptyReceipt, MAX_ASSERTIONS, MAX_REQUESTS, safeNumber } from './reviewed-api-contract.js';
const origin = bookingOrigin(process.env.APP_ORIGIN ?? '');
const sha = process.env.TESTOPS_REVIEWED_API_SOURCE_SHA256 ?? '';
const receipt = emptyReceipt(sha, 'script');
let problem;
function stop(reason) { problem ??= reason; throw new Error('观察已中止'); }
const transport = globalThis.fetch;
let calls = 0;
globalThis.fetch = async (input, init) => {
    if (++calls > MAX_REQUESTS)
        stop('count-limit');
    if (!(input instanceof URL) || input.origin !== origin || input.username || input.password || input.hash ||
        init?.redirect !== 'error')
        stop('target');
    const method = init.method;
    const route = method === 'GET' && /^\/api\/availability\?date=\d{4}-\d{2}-\d{2}$/.test(input.pathname + input.search) ? 'availability' :
        method === 'POST' && input.pathname === '/api/bookings' && !input.search ? 'bookings' :
            method === 'DELETE' && /^\/api\/bookings\/[0-9a-f-]{36}$/.test(input.pathname) && !input.search ? 'booking' : null;
    if (!route || (method !== 'GET' && method !== 'POST' && method !== 'DELETE'))
        stop('target');
    const headers = new Headers(init.headers);
    if ([...headers].some(([k, v]) => k !== 'content-type' || v !== 'application/json'))
        stop('target');
    let qty = null;
    if (method === 'POST') {
        if (typeof init.body !== 'string' || Buffer.byteLength(init.body) > 4096)
            stop('shape');
        let req;
        try {
            req = JSON.parse(init.body);
        }
        catch {
            stop('shape');
        }
        if (!req || typeof req !== 'object' || Array.isArray(req) || Object.keys(req).some(k => !['name', 'qty', 'date'].includes(k)))
            stop('shape');
        if ('qty' in req && typeof req.qty === 'number' && Number.isInteger(req.qty) && req.qty >= 0 && req.qty <= 3)
            qty = req.qty;
    }
    else if (init.body != null)
        stop('shape');
    const start = performance.now();
    try {
        // 新建传输选项而非转发任意自定义 dispatcher；不转发宿主环境或认证头。
        const response = await transport(input, { method, headers, redirect: 'error', ...(init.body == null ? {} : { body: init.body }),
            signal: init.signal ? AbortSignal.any([init.signal, AbortSignal.timeout(4000)]) : AbortSignal.timeout(4000) });
        if (new URL(response.url).origin !== origin)
            stop('target');
        const fact = { method, route, status: response.status, qty, remaining: null, durationMs: 0 };
        receipt.requests.push(fact);
        const reader = response.body?.getReader();
        if (!reader)
            stop('shape');
        let size = 0;
        const chunks = [];
        try {
            for (;;) {
                const next = await reader.read();
                if (next.done)
                    break;
                const value = next.value;
                if (!(value instanceof Uint8Array))
                    stop('shape');
                size += value.byteLength;
                if (size > 16 * 1024) {
                    void reader.cancel().catch(() => { });
                    stop('response-limit');
                }
                chunks.push(value);
            }
        }
        finally {
            reader.releaseLock();
            fact.durationMs = Math.round(performance.now() - start);
        }
        const bytes = Buffer.concat(chunks);
        let data;
        try {
            data = JSON.parse(bytes.toString('utf8'));
        }
        catch {
            stop('shape');
        }
        if (data === null || typeof data !== 'object' || Array.isArray(data))
            stop('shape');
        if ('remaining' in data && typeof data.remaining === 'number' && Number.isInteger(data.remaining) && data.remaining >= 0 && data.remaining <= 2)
            fact.remaining = data.remaining;
        if (response.ok && fact.remaining === null)
            stop('shape');
        // 保留实际响应字节、HTTP 状态和 URL，既不补字段也不改业务值。
        const bounded = new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
        Object.defineProperty(bounded, 'url', { value: response.url });
        return bounded;
    }
    catch {
        stop(problem ?? 'network');
    }
};
for (const kind of ['equal', 'match']) {
    const original = assert[kind];
    Object.defineProperty(assert, kind, { configurable: true, writable: true, value: (...args) => {
            if (receipt.assertions.length >= MAX_ASSERTIONS)
                stop('count-limit');
            const a = { kind, request: receipt.requests.length, passed: false, actual: safeNumber(args[0]), expected: safeNumber(args[1]) };
            receipt.assertions.push(a);
            Reflect.apply(original, assert, args);
            a.passed = true;
        } });
}
const body = readFileSync(0);
try {
    if (!body.length || body.length > 65536 || createHash('sha256').update(body).digest('hex') !== sha)
        stop('source');
    await import('data:text/javascript;base64,' + body.toString('base64'));
    if (!receipt.assertions.length || !receipt.requests.length)
        stop('no-observations');
    if (problem)
        stop(problem);
    if (receipt.assertions.some(a => !a.passed)) {
        receipt.outcome = 'assertion-failed';
        receipt.reason = 'assertion';
    }
    else {
        receipt.outcome = 'passed';
        receipt.reason = 'ok';
    }
}
catch {
    if (!problem && receipt.assertions.some(a => !a.passed)) {
        receipt.outcome = 'assertion-failed';
        receipt.reason = 'assertion';
    }
    else
        receipt.reason = problem ?? 'script';
}
// 子进程正常 stdout/stderr 与错误栈均不可作为公开报告；只有 fd 3 携带白名单回执。
writeFileSync(3, JSON.stringify(receipt));
