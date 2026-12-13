import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import { parseAssetBytes } from '../../core/assets/parse.js';
import { prepareBoundReadWorkflow, runBoundReadWorkflow } from '../../core/generation/bound-read-workflow.js';
import { compileRegisteredFixtureResponses } from '../../core/generation/registered-fixture-read.js';
function invalid() { throw new Error('合成只读目录无效'); }
function decode(bytes) {
    if (!(bytes instanceof Uint8Array) || !bytes.length || bytes.length > 32768)
        invalid();
    const raw = Buffer.from(bytes), p = parseAssetBytes(raw, 'registered-catalog', 'json');
    if (!p.ok || !p.value || typeof p.value !== 'object' || Array.isArray(p.value))
        invalid();
    const d = p.value;
    if (Object.keys(d).sort().join(',') !== 'catalog,id,plan,rows,version' || d.version !== 1 ||
        typeof d.id !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/.test(d.id))
        invalid();
    const { steps } = prepareBoundReadWorkflow(d.plan, d.catalog);
    const reply = compileRegisteredFixtureResponses(d.catalog, d.rows);
    if (d.rows.some(row => row.status !== 200 || Buffer.byteLength(JSON.stringify(reply(row.operation, row.argument).body)) > 1024))
        invalid();
    return { d, reply, summary: { id: d.id, stepIds: steps.map(s => s.id), stepExpectations: steps.map(s => ({ id: s.id, assertions: 1 + s.assertions.length })), digest: 'sha256:' + createHash('sha256').update(raw).digest('hex'), maxRequests: steps.length } };
}
/** 纯预检。路由完全由登记顺序构造，输入不包含 URL、方法、标头或文件路径。 */
export function prepareRegisteredCatalog(bytes) { return decode(bytes).summary; }
export async function runRegisteredCatalogHttp(bytes, signal) {
    signal?.throwIfAborted();
    const { d, reply, summary } = decode(bytes);
    const abort = AbortSignal.any([AbortSignal.timeout(5000), ...(signal ? [signal] : [])]);
    // 每实例一次性路由前缀不返回到报告，也不接受外部提供的地址。
    const prefix = '/' + randomBytes(20).toString('hex') + '/';
    const routes = new Map(d.rows.map((r, i) => [JSON.stringify([r.operation, r.argument]), prefix + i]));
    let actualRequests = 0, responseBodyBytes = 0, expected = '';
    const server = createServer({ maxHeaderSize: 2048 }, (req, res) => {
        if (!expected || req.url !== expected || req.method !== 'GET' || actualRequests >= summary.maxRequests) {
            res.writeHead(404);
            res.end();
            return;
        }
        const row = d.rows[Number(expected.slice(prefix.length))];
        expected = '';
        actualRequests++;
        res.writeHead(row.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply(row.operation, row.argument).body));
    });
    try {
        const ready = once(server, 'listening');
        server.listen(0, '127.0.0.1');
        await ready;
        const addr = server.address();
        if (!addr || typeof addr === 'string' || addr.address !== '127.0.0.1')
            invalid();
        const port = addr.port;
        const result = await runBoundReadWorkflow(d.plan, d.catalog, (op, arg) => {
            abort.throwIfAborted();
            const path = routes.get(JSON.stringify([op, arg]));
            if (!path)
                invalid();
            expected = path;
            return new Promise((resolve, reject) => {
                const req = request({ host: '127.0.0.1', port, path, method: 'GET', agent: false, signal: abort, maxHeaderSize: 2048 }, res => {
                    if (res.socket.remoteAddress !== '127.0.0.1' || res.socket.remotePort !== port || res.statusCode !== 200 ||
                        res.headers['content-type'] !== 'application/json' || res.headers['content-encoding'] !== undefined) {
                        req.destroy(new Error('响应不符合登记'));
                        return;
                    }
                    const chunks = [];
                    let size = 0;
                    res.on('data', (b) => {
                        size += b.length;
                        responseBodyBytes += b.length;
                        if (size > 1024 || responseBodyBytes > summary.maxRequests * 1024) {
                            req.destroy(new Error('响应超限'));
                            return;
                        }
                        chunks.push(b);
                    });
                    res.once('error', reject);
                    res.once('end', () => {
                        const decoded = parseAssetBytes(Buffer.concat(chunks), 'fixture-response', 'json');
                        if (!decoded.ok) {
                            reject(new Error('响应格式错误'));
                            return;
                        }
                        resolve({ status: 200, body: decoded.value });
                    });
                });
                req.once('error', reject);
                req.end();
            });
        });
        abort.throwIfAborted();
        return { actualRequests, responseBodyBytes, serviceClosed: true, ...result };
    }
    finally {
        if (server.listening) {
            const stopped = once(server, 'close');
            server.close();
            server.closeAllConnections();
            await stopped;
        }
    }
}
