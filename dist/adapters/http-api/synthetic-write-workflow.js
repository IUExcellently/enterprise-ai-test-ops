import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { isDeepStrictEqual } from 'node:util';
const cases = [
    { dataset: 'minimum', seats: 1, change: 4 },
    { dataset: 'below', seats: 0, change: null },
    { dataset: 'maximum', seats: 4, change: 1 },
    { dataset: 'above', seats: 5, change: null },
];
/** 独占工程夹具：仅内存草稿，既不接受目标地址，也不把响应值插入路径。 */
export async function runSyntheticWriteWorkflow(mode) {
    if (!['normal', 'fault', 'recovery'].includes(mode))
        throw new Error('合成模式无效');
    const token = randomUUID();
    const drafts = new Map();
    let requests = 0;
    const server = createServer({ maxHeaderSize: 1024 }, (req, res) => {
        function reply(status, body) {
            res.writeHead(status, { 'content-type': 'application/json', 'connection': 'close' });
            res.end(JSON.stringify(body));
        }
        if (req.headers['x-fixture'] !== token || req.headers['transfer-encoding'] !== undefined ||
            Number(req.headers['content-length'] ?? 0) > 64)
            return reply(400, {});
        const row = cases.find(item => req.url === '/drafts/' + item.dataset);
        if (!row)
            return reply(404, {});
        let data = '';
        req.on('error', () => res.destroy());
        req.on('data', (chunk) => { data += chunk.toString('utf8'); });
        req.once('end', () => {
            requests++;
            const id = row.dataset;
            if (req.method === 'GET' && !data) {
                return drafts.has(id) ? reply(200, { id, seats: drafts.get(id) }) : reply(404, {});
            }
            if (req.headers['content-type'] !== 'application/json')
                return reply(415, {});
            if (req.method === 'POST' && !drafts.has(id) && data === JSON.stringify({ seats: row.seats })) {
                if (row.seats < 1 || row.seats > 4)
                    return reply(422, { code: 'invalid-seats' });
                drafts.set(id, row.seats);
                return reply(201, { id });
            }
            if (req.method === 'PATCH' && drafts.has(id) && row.change !== null &&
                data === JSON.stringify({ seats: row.change })) {
                // 故障只影响首行持久化；写响应仍然成功，必须回读才能检出。
                if (mode !== 'fault' || id !== 'minimum')
                    drafts.set(id, row.change);
                return reply(200, { id });
            }
            reply(400, {});
        });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const results = [];
    try {
        const addr = server.address();
        if (!addr || typeof addr === 'string' || addr.address !== '127.0.0.1')
            throw new Error('回环服务不可用');
        const port = addr.port;
        function send(id, method, seats) {
            return new Promise((resolve, reject) => {
                const req = request({ host: '127.0.0.1', port, path: '/drafts/' + id, method, agent: false, maxHeaderSize: 1024,
                    headers: { 'x-fixture': token, 'content-type': 'application/json' } }, res => {
                    let body = '';
                    res.on('error', reject);
                    res.on('data', (chunk) => {
                        if (body.length + chunk.length > 256)
                            return res.destroy(new Error('响应超限'));
                        body += chunk.toString('utf8');
                    });
                    res.once('end', () => {
                        try {
                            resolve({ status: res.statusCode ?? 0, body: JSON.parse(body) });
                        }
                        catch {
                            reject(new Error('响应格式无效'));
                        }
                    });
                });
                const timer = setTimeout(() => req.destroy(new Error('回环请求超时')), 1000);
                req.once('close', () => clearTimeout(timer));
                req.once('error', reject);
                req.end(seats === undefined ? undefined : JSON.stringify({ seats }));
            });
        }
        for (const { dataset: id, seats, change } of cases) {
            const pending = change === null ? 'Not Run' : 'Blocked';
            const steps = { create: 'Blocked', readCreated: pending, update: pending, readUpdated: pending };
            function check(step, actual, status, body) {
                const ok = actual.status === status && isDeepStrictEqual(actual.body, body);
                steps[step] = ok ? 'Passed' : 'Failed';
                return ok;
            }
            const created = await send(id, 'POST', seats);
            if (change === null) {
                check('create', created, 422, { code: 'invalid-seats' });
                if (drafts.has(id))
                    steps.create = 'Failed';
            }
            else if (check('create', created, 201, { id }) &&
                check('readCreated', await send(id, 'GET'), 200, { id, seats }) &&
                check('update', await send(id, 'PATCH', change), 200, { id })) {
                check('readUpdated', await send(id, 'GET'), 200, { id, seats: change });
            }
            results.push({ dataset: id, steps, status: Object.values(steps).every(s => s === 'Passed' || s === 'Not Run') ? 'Passed' : 'Failed' });
        }
        return { status: results.every(r => r.status === 'Passed') ? 'Passed' : 'Failed', requests, results, formalRunId: null };
    }
    finally {
        drafts.clear();
        await new Promise(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
    }
}
