import { parseAssetBytes } from '../../core/assets/parse.js';
import { request } from 'node:http';
import { performance } from 'node:perf_hooks';
import { reviewApiPlan } from '../../core/generation/api-plan.js';
const LIMIT = 16 * 1024;
function blank(index) {
    return { index, status: 'not-run', httpStatus: null, statusMatched: null, jsonMatched: null, bytes: 0, durationMs: 0, reason: null };
}
function dispatch(port, step, entry, deadline, signal) {
    const start = performance.now();
    return new Promise((resolve) => {
        let done = false;
        const req = request({ hostname: '127.0.0.1', port, method: 'GET', path: step.path, agent: false,
            maxHeaderSize: 8192, headers: { accept: 'application/json', 'accept-encoding': 'identity' } });
        function finish(status, reason) {
            if (done)
                return;
            done = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', cancel);
            Object.assign(entry, { status, reason, durationMs: Math.round(performance.now() - start) });
            req.destroy();
            resolve();
        }
        const cancel = () => finish('error', 'cancelled');
        const timer = setTimeout(() => finish('error', 'timeout'), Math.max(1, Math.min(2000, deadline - start)));
        signal?.addEventListener('abort', cancel, { once: true });
        req.on('error', () => finish('error', 'network'));
        req.on('upgrade', socketUpgrade);
        function socketUpgrade(_res, socket) { socket.destroy(); finish('error', 'network'); }
        req.on('response', (res) => {
            res.on('error', () => finish('error', 'network'));
            res.on('aborted', () => finish('error', 'network'));
            if (done) {
                res.destroy();
                return;
            }
            const status = res.statusCode ?? 0;
            entry.httpStatus = status;
            if (status >= 300 && status < 400) {
                finish('error', 'redirect');
                return;
            }
            if (Number(res.headers['content-length']) > LIMIT) {
                finish('error', 'oversize');
                return;
            }
            if ((res.headers['content-encoding'] ?? 'identity').toLowerCase() !== 'identity') {
                finish('error', 'encoding');
                return;
            }
            const chunks = [];
            res.on('data', (part) => {
                if (done)
                    return;
                if (part.length > LIMIT - entry.bytes) {
                    finish('error', 'oversize');
                    return;
                }
                entry.bytes += part.length;
                if (step.expect.json)
                    chunks.push(part);
            });
            res.on('end', () => {
                if (done)
                    return;
                entry.statusMatched = status === step.expect.status;
                if (!entry.statusMatched) {
                    finish('failed', 'status');
                    return;
                }
                const check = step.expect.json;
                if (check) {
                    try {
                        const mime = (res.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase();
                        if (mime !== 'application/json' && !/^application\/[a-z0-9.-]+\+json$/.test(mime ?? ''))
                            throw new Error();
                        const parsed = parseAssetBytes(Buffer.concat(chunks), 'response.json', 'json');
                        if (!parsed.ok)
                            throw new Error();
                        const obj = parsed.value;
                        entry.jsonMatched = obj !== null && typeof obj === 'object' && !Array.isArray(obj) &&
                            Object.hasOwn(obj, check.field) && obj[check.field] === check.value;
                    }
                    catch {
                        finish('error', 'invalid-json');
                        return;
                    }
                    if (!entry.jsonMatched) {
                        finish('failed', 'field');
                        return;
                    }
                }
                finish('passed', null);
            });
        });
        if (signal?.aborted)
            cancel();
        else
            req.end();
    });
}
/** 重新验证并快照化全部步骤；摘要由调用方在同次读取原始字节时比对。 */
export async function executeApiPlan(review, signal) {
    if (!/^[a-f0-9]{64}$/.test(review.sha256))
        throw new Error('invalid-review');
    const { plan } = reviewApiPlan(Buffer.from(JSON.stringify(review.plan)));
    const target = new URL(plan.target);
    if (target.origin + '/' !== plan.target || target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || Number(target.port) < 1024)
        throw new Error('invalid-target');
    const result = { version: 1, planSHA256: review.sha256, outcome: 'passed', steps: plan.steps.map((_, i) => blank(i)) };
    const deadline = performance.now() + 8000;
    for (const [i, step] of plan.steps.entries()) {
        const entry = result.steps[i];
        if (signal?.aborted || performance.now() >= deadline) {
            entry.status = 'error';
            entry.reason = signal?.aborted ? 'cancelled' : 'timeout';
        }
        else
            await dispatch(Number(target.port), step, entry, deadline, signal);
        if (entry.status !== 'passed') {
            result.outcome = entry.status === 'failed' ? 'failed' : 'error';
            break;
        }
    }
    return result;
}
