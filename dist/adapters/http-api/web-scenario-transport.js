import { request } from 'node:http';
function bounded(n, min, max) { return Number.isSafeInteger(n) && n >= min && n <= max; }
function pathOK(p, origin) {
    if (!/^\/(?!\/)[A-Za-z0-9_./~-]*(?:\?[A-Za-z0-9_=&.+~-]+)?$/.test(p))
        return false;
    const u = new URL(p, origin);
    return u.origin === origin && u.pathname + u.search === p;
}
/** 单一合成监听器的一次授权预算；失败即封闭，不能拿同一实例重试。 */
export function createScenarioTransport(o) {
    const { origin, maxRequests, maxPostRequests, maxRequestBytes, maxResponseBytes, timeoutMs, ownsListener } = o;
    const u = new URL(origin);
    if (!/^http:\/\/127\.0\.0\.1:[0-9]+$/.test(origin) || origin !== u.origin || !bounded(Number(u.port), 1024, 65535) ||
        !bounded(maxRequests, 1, 1000) || !bounded(maxPostRequests, 0, maxRequests) || !bounded(maxRequestBytes, 1, 65536) ||
        !bounded(maxResponseBytes, 1, 1048576) || !bounded(timeoutMs, 1, 90000))
        throw Error('scenario-policy-invalid');
    const routes = new Map();
    for (const r of o.routes) {
        const k = r.method + ' ' + r.path;
        if (routes.has(k) || !pathOK(r.path, origin) || !['GET', 'POST'].includes(r.method) ||
            (r.redirect !== null && !pathOK(r.redirect, origin)) ||
            (r.method === 'POST' ? !r.allowedBodies?.length : !!r.allowedBodies?.length) ||
            r.allowedBodies?.some(b => typeof b !== 'string' || Buffer.byteLength(b) > maxRequestBytes))
            throw Error('scenario-policy-invalid');
        routes.set(k, { ...r, ...(r.allowedBodies ? { allowedBodies: [...r.allowedBodies] } : {}) });
    }
    for (const r of routes.values())
        if (r.redirect !== null && !routes.has('GET ' + r.redirect))
            throw Error('scenario-policy-invalid');
    let requests = 0, postRequests = 0, busy = false, terminal = null;
    function fail(unknown = false) {
        if (unknown)
            terminal = 'post-outcome-unknown';
        terminal ??= 'scenario-exchange-denied';
        throw Error(terminal);
    }
    async function exchange({ method, url, body, signal }) {
        if (terminal || busy)
            fail();
        busy = true;
        let sentPost = false;
        try {
            const path = url.slice(origin.length), r = routes.get(method + ' ' + path);
            if (url !== origin + path || !r || !ownsListener() || signal.aborted || requests >= maxRequests ||
                (method === 'GET' ? body !== null : typeof body !== 'string' || !r.allowedBodies?.includes(body) || postRequests >= maxPostRequests))
                fail();
            requests++;
            if (method === 'POST')
                postRequests++;
            return await new Promise((resolve, reject) => {
                const req = request({ host: '127.0.0.1', port: Number(u.port), family: 4, path, method, agent: false, signal, maxHeaderSize: 8192,
                    headers: method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded', Origin: origin, 'Content-Length': Buffer.byteLength(body) } : {} });
                const stop = () => { req.destroy(); reject(Error('scenario-exchange-denied')); };
                const timer = setTimeout(stop, timeoutMs);
                req.once('close', () => clearTimeout(timer));
                req.on('error', stop);
                req.once('upgrade', (_res, socket) => { socket.destroy(); stop(); });
                req.once('socket', socket => socket.once('connect', () => {
                    try {
                        if (terminal || signal.aborted || !ownsListener() || socket.remoteAddress !== '127.0.0.1' || socket.remotePort !== Number(u.port))
                            return stop();
                        sentPost = method === 'POST';
                        req.end(body);
                    }
                    catch {
                        stop();
                    }
                }));
                req.once('response', res => {
                    const chunks = [];
                    let size = 0;
                    res.on('error', stop);
                    res.once('aborted', stop);
                    const h = res.headersDistinct;
                    if (h['set-cookie'] || h['content-encoding'] || h['www-authenticate'] ||
                        Number(res.headers['content-length'] ?? 0) > maxResponseBytes)
                        return stop();
                    const redirect = res.statusCode === 303 && r.redirect !== null && h.location?.length === 1 && h.location[0] === r.redirect;
                    const html = res.statusCode === 200 && r.redirect === null && !h.location && h['content-type']?.length === 1 &&
                        /^text\/html(?:\s*;\s*charset=utf-8)?$/i.test(h['content-type'][0] ?? '');
                    if (!html && !redirect)
                        return stop();
                    res.on('data', (b) => { size += b.length; if (size > maxResponseBytes || (redirect && size > 0))
                        stop();
                    else
                        chunks.push(b); });
                    res.once('end', () => {
                        try {
                            if (!res.complete || terminal || signal.aborted || !ownsListener())
                                return stop();
                            if (redirect)
                                resolve({ status: 303, location: r.redirect });
                            else
                                resolve({ status: 200, html: new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)) });
                        }
                        catch {
                            stop();
                        }
                    });
                });
            });
        }
        catch {
            return fail(sentPost);
        }
        finally {
            busy = false;
        }
    }
    return { exchange, stats: () => ({ requests, postRequests, terminal }) };
}
