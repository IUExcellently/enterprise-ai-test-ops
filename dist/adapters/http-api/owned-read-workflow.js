import { createServer, request } from 'node:http';
import { once } from 'node:events';
import { parseAssetBytes } from '../../core/assets/parse.js';
import { runBoundReadWorkflow } from '../../core/generation/bound-read-workflow.js';
const cases = {
    workorders: { id: 'wo17', link: 7, state: 'assigned', section: 'ops', prefix: '/requests', idKey: 'item', linkKey: 'queue', stateKey: 'state', sectionKey: 'section' },
    rooms: { id: 'rm24', link: 2, state: 'reserved', section: 'east', prefix: '/spaces', idKey: 'room', linkKey: 'floor', stateKey: 'availability', sectionKey: 'wing' },
};
/** 固定工程场景的服务独占临时端口；执行内核不接触 URL，客户端不接受目标、凭证或写操作。 */
export async function runOwnedReadWorkflow(catalog, mode, signal) {
    if (!Object.hasOwn(cases, catalog) || !['normal', 'fault', 'recovery'].includes(mode))
        throw new Error('合成目录或模式不受支持');
    signal?.throwIfAborted();
    const c = cases[catalog], pointer = (k) => '/' + k;
    const ops = [
        { id: 'search', input: null, fields: { [pointer(c.idKey)]: { values: [c.id] } } },
        { id: 'details', input: { values: [c.id] }, fields: { [pointer(c.linkKey)]: { values: [c.link] }, [pointer(c.stateKey)]: { values: [c.state] } } },
        { id: 'relation', input: { values: [c.link] }, fields: { [pointer(c.sectionKey)]: { values: [c.section] } } },
        { id: 'summary', input: null, fields: { '/available': { values: [true] } } },
    ];
    const plan = { id: catalog + '-review', steps: [
            { id: 'find', operation: 'search', needs: [], argument: null, expectStatus: 200, assertions: [{ pointer: pointer(c.idKey), equals: c.id }] },
            { id: 'detail', operation: 'details', needs: ['find'], argument: { from: 'find', pointer: pointer(c.idKey) }, expectStatus: 200, assertions: [{ pointer: pointer(c.stateKey), equals: c.state }] },
            { id: 'related', operation: 'relation', needs: ['detail'], argument: { from: 'detail', pointer: pointer(c.linkKey) }, expectStatus: 200, assertions: [{ pointer: pointer(c.sectionKey), equals: c.section }] },
            { id: 'independent', operation: 'summary', needs: [], argument: null, expectStatus: 200, assertions: [{ pointer: '/available', equals: true }] },
        ] };
    // 服务端数据与计划预期分离；工程故障只改变详情业务值，不改用例或预期。
    const serviceRoutes = catalog === 'workorders' ? {
        '/requests/list': { item: 'wo17' }, '/requests/details/wo17': { state: mode === 'fault' ? 'pending' : 'assigned', queue: 7 },
        '/requests/relation/7': { section: 'ops' }, '/requests/summary': { available: true },
    } : {
        '/spaces/list': { room: 'rm24' }, '/spaces/details/rm24': { availability: mode === 'fault' ? 'vacant' : 'reserved', floor: 2 },
        '/spaces/relation/2': { wing: 'east' }, '/spaces/summary': { available: true },
    };
    let accepted = 0, bytes = 0;
    const server = createServer((req, res) => {
        const path = req.url ?? '';
        if (req.method !== 'GET' || !Object.hasOwn(serviceRoutes, path) || accepted >= 4) {
            res.writeHead(404);
            res.end();
            return;
        }
        accepted++;
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(serviceRoutes[path]));
    });
    const abort = AbortSignal.any(signal ? [signal, AbortSignal.timeout(5000)] : [AbortSignal.timeout(5000)]);
    let result;
    try {
        const listening = once(server, 'listening');
        server.listen(0, '127.0.0.1');
        await listening;
        const addr = server.address();
        if (!addr || typeof addr === 'string' || addr.address !== '127.0.0.1')
            throw new Error('无法建立独占合成服务');
        const port = addr.port;
        result = await runBoundReadWorkflow(plan, ops, (op, arg) => {
            abort.throwIfAborted();
            const path = op === 'search' && arg === null ? c.prefix + '/list' : op === 'details' && arg === c.id ? c.prefix + '/details/' + c.id :
                op === 'relation' && arg === c.link ? c.prefix + '/relation/' + c.link : op === 'summary' && arg === null ? c.prefix + '/summary' : undefined;
            if (!path)
                throw new Error('操作未绑定');
            return new Promise((resolve, reject) => {
                const req = request({ method: 'GET', host: '127.0.0.1', port, path, agent: false, maxHeaderSize: 2048, signal: abort }, res => {
                    if (res.socket.remoteAddress !== '127.0.0.1' || res.socket.remotePort !== port || res.statusCode !== 200 ||
                        res.headers['content-type'] !== 'application/json' || res.headers['content-encoding'] !== undefined) {
                        req.destroy(new Error('合成响应元数据不符'));
                        return;
                    }
                    const chunks = [];
                    let n = 0;
                    res.on('data', (b) => { n += b.length; bytes += b.length; if (n > 1024 || bytes > 4096) {
                        req.destroy(new Error('超预算'));
                        return;
                    } chunks.push(b); });
                    res.once('error', reject);
                    res.once('end', () => {
                        const p = parseAssetBytes(Buffer.concat(chunks), 'owned-response', 'json');
                        if (!p.ok) {
                            reject(new Error('响应格式错误'));
                            return;
                        }
                        resolve({ status: 200, body: p.value });
                    });
                });
                req.once('error', reject);
                req.end();
            });
        });
        abort.throwIfAborted();
    }
    finally {
        if (server.listening) {
            const closed = once(server, 'close');
            server.close();
            server.closeAllConnections();
            await closed;
        }
    }
    return { classification: 'engineering-only', catalog, mode, actualRequests: accepted, responseBodyBytes: bytes,
        serviceClosed: !server.listening, formalRunId: null, formalEvidenceCount: 0, ...result };
}
