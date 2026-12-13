import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { runTwoStepFunctionalContract } from '../../core/generation/two-step-functional-contract.js';
import { parseAssetBytes } from '../../core/assets/parse.js';
const catalogs = {
    course: { list: '/courses', detail: '/registrations', key: 'enrollment', attribute: 'seats', low: 0, high: 3 },
    warehouse: { list: '/stock', detail: '/bins', key: 'bin', attribute: 'units', low: 1, high: 5 },
};
function isRecord(x) {
    return x !== null && typeof x === 'object' && !Array.isArray(x);
}
/** 每个请求只能使用同一次调用独占的回环服务，不开放 URL、凭证、重定向和代理。 */
function getJson(server, path, remaining) {
    const addr = server.address();
    if (!addr || typeof addr === 'string' || addr.address !== '127.0.0.1' || remaining < 1)
        throw new Error('合成服务不可用');
    return new Promise((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: addr.port, path, method: 'GET', agent: false, maxHeaderSize: 1024,
            headers: { accept: 'application/json', 'accept-encoding': 'identity' } });
        const timer = setTimeout(() => req.destroy(new Error('请求超时')), 1000);
        req.once('close', () => clearTimeout(timer));
        req.once('error', () => reject(new Error('合成请求中断')));
        req.once('response', res => {
            const status = res.statusCode ?? 0;
            if ((status >= 300 && status < 400) || res.headers['content-type'] !== 'application/json' || res.headers['content-encoding'] !== undefined) {
                req.destroy(new Error('拒绝响应'));
                return;
            }
            let bytes = 0;
            const chunks = [];
            res.on('data', (part) => {
                bytes += part.length;
                if (bytes > Math.min(remaining, 1024)) {
                    req.destroy(new Error('超过响应预算'));
                    return;
                }
                chunks.push(part);
            });
            res.once('error', () => reject(new Error('响应中断')));
            res.once('end', () => {
                const parsed = parseAssetBytes(Buffer.concat(chunks), 'fixture.json', 'json');
                if (!parsed.ok) {
                    reject(new Error('响应格式无效'));
                    return;
                }
                resolve({ status, body: parsed.value, bytes });
            });
        });
        req.end();
    });
}
/** 仅工程诊断：同一实际 HTTP 客户端与数据流驱动两个独立合成目录；不创建正式 Run 或证据。 */
export async function runSyntheticApiWorkflow(catalog, mode, rows) {
    if (!Object.hasOwn(catalogs, catalog) || !['normal', 'fault', 'recovery'].includes(mode) || !Array.isArray(rows) || !rows.length || rows.length > 8)
        throw new Error('合成执行范围无效');
    const dataset = rows.map((r) => {
        if (!isRecord(r) || Object.keys(r).sort().join(',') !== 'id,quantity' || typeof r.id !== 'string' || !/^[a-z][a-z0-9-]{0,31}$/.test(r.id) ||
            !Number.isSafeInteger(r.quantity) || r.quantity < -32 || r.quantity > 32)
            throw new Error('合成数据无效');
        return { id: r.id, quantity: r.quantity };
    });
    if (new Set(dataset.map(x => x.id)).size !== dataset.length)
        throw new Error('数据集身份重复');
    const def = catalogs[catalog];
    // 每行只生成一个不含业务信息的有限句柄，不接受来自响应的路径段或 URL。
    const byKey = new Map();
    const service = createServer((req, res) => {
        const url = new URL(req.url ?? '/', 'http://127.0.0.1');
        let status = 404;
        let body = {};
        if (req.method === 'GET' && url.pathname === def.list) {
            const id = url.searchParams.get('row'), row = dataset.find(x => x.id === id);
            if (row) {
                // 两个夹具各自的服务端规则与执行端预期分开，故障仅改变详情值。
                const accepted = catalog === 'course' ? row.quantity >= 0 && row.quantity <= 3 : row.quantity >= 1 && row.quantity <= 5;
                if (accepted) {
                    const key = 'k' + (dataset.indexOf(row) + 1);
                    byKey.set(key, row);
                    status = 200;
                    body = { [def.key]: key };
                }
                else {
                    status = 422;
                    body = { code: 'quantity-invalid' };
                }
            }
        }
        else if (req.method === 'GET' && url.pathname.startsWith(def.detail + '/')) {
            const row = byKey.get(url.pathname.slice(def.detail.length + 1));
            if (row) {
                status = 200;
                body = { [def.attribute]: row.quantity + (mode === 'fault' ? 1 : 0) };
            }
        }
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(body));
    });
    let results;
    let requests = 0, bytes = 0;
    const deadline = Date.now() + 8000;
    async function dispatch(path) {
        if (++requests > 16 || Date.now() >= deadline)
            throw new Error('超过执行预算');
        const response = await getJson(service, path, 8192 - bytes);
        bytes += response.bytes;
        return response;
    }
    try {
        const listening = once(service, 'listening');
        service.listen(0, '127.0.0.1');
        await listening;
        results = await runTwoStepFunctionalContract({
            lookupOperation: 'list', detailOperation: 'detail', lookupValuePointer: '/' + def.key, detailValuePointer: '/' + def.attribute,
            rejectedCodePointer: '/code', rejectedCode: 'quantity-invalid', acceptedStatus: 200, rejectedStatus: 422, detailStatus: 200,
            minimum: def.low, maximum: def.high,
        }, dataset, new Set(dataset.map((_, i) => 'k' + (i + 1))), (op, input) => {
            if (op === 'list' && dataset.some(r => r.id === input))
                return dispatch(def.list + '?row=' + input);
            if (op === 'detail' && /^k[1-8]$/.test(input))
                return dispatch(def.detail + '/' + input);
            throw new Error('未批准的合成操作');
        });
    }
    finally {
        if (service.listening) {
            const closed = once(service, 'close');
            service.close();
            service.closeAllConnections();
            await closed;
        }
    }
    return { classification: 'engineering-only', catalog, mode, requests, bytes, results,
        status: results.every(x => x.search === 'Passed' && (!x.detailRequired || x.detail === 'Passed')) ? 'Passed' : 'Failed',
        formalRunId: null, formalEvidenceCount: 0 };
}
