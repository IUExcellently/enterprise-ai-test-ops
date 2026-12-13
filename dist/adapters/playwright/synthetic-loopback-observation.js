import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { createServer, request } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
const host = '127.0.0.1', path = '/synthetic/dispatch', limit = 4096;
const script = "document.querySelector('select').onchange=e=>{const show=e.target.selectedIndex===1;document.querySelector('section').hidden=!show;document.querySelector('input').required=show;};";
const csp = "default-src 'none'; script-src 'sha256-" + createHash('sha256').update(script).digest('base64') + "'; base-uri 'none'; form-action 'none'; connect-src 'none'";
const doc = Buffer.from('<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="' + csp + '"><label for="kind">交接方式</label><select id="kind"><option>自取</option><option>配送</option></select><section hidden><label for="addr">配送地点</label><input id="addr"></section><script>' + script + '</script>');
const digest = (x) => 'sha256:' + createHash('sha256').update(x).digest('hex');
/** 一次性服务和客户都由此函数持有；没有用于传入 URL、脚本、端口、重定向及代理的接口。 */
async function fetchOwned(signal) {
    signal.throwIfAborted();
    const key = randomBytes(32).toString('hex');
    let accepted = 0, attempts = 0, port = 0;
    const server = createServer({ maxHeaderSize: 2048, headersTimeout: 2000, requestTimeout: 2000 }, (req, res) => {
        attempts++;
        const token = req.headers['x-fixture-token'];
        if (attempts !== 1 || req.socket.remoteAddress !== host || req.headers.host !== host + ':' + port || req.method !== 'GET' || req.url !== path || typeof token !== 'string' || Buffer.byteLength(token) !== 64 || !timingSafeEqual(Buffer.from(token), Buffer.from(key))) {
            res.destroy();
            return;
        }
        accepted++;
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': doc.length, Connection: 'close' });
        res.end(doc);
    });
    server.maxConnections = 1;
    server.setTimeout(2000, s => s.destroy());
    try {
        await new Promise((resolve, reject) => { server.once('error', reject); server.listen({ host, port: 0, exclusive: true }, resolve); });
        const addr = server.address();
        if (!addr || typeof addr === 'string' || addr.address !== host)
            throw Error('loopback-address-mismatch');
        port = addr.port;
        const bytes = await new Promise((resolve, reject) => {
            const req = request({ hostname: host, port, path, method: 'GET', agent: false, headers: { 'x-fixture-token': key }, signal }, res => {
                res.on('error', reject);
                if (res.statusCode !== 200 || res.headers['content-length'] !== String(doc.length) || res.headers['content-type'] !== 'text/html; charset=utf-8' || res.headers.location || res.headers['transfer-encoding']) {
                    res.destroy(Error('loopback-header-mismatch'));
                    return;
                }
                const parts = [];
                let size = 0;
                res.on('data', (part) => { size += part.length; if (size > limit || size > doc.length) {
                    res.destroy(Error('loopback-budget-exceeded'));
                    return;
                } parts.push(part); });
                res.on('end', () => { const out = Buffer.concat(parts); if (!res.complete || !out.equals(doc))
                    reject(Error('loopback-document-mismatch'));
                else
                    resolve(out); });
            });
            req.on('error', reject);
            req.setTimeout(2000, () => req.destroy(Error('loopback-request-timeout')));
            req.end();
        });
        if (accepted !== 1 || attempts !== 1)
            throw Error('loopback-hit-count');
        return bytes;
    }
    finally {
        if (server.listening)
            await new Promise((resolve, reject) => { server.close(err => err ? reject(err) : resolve()); server.closeAllConnections(); });
    }
}
/** 进程真实 HTTP 读取后先关闭服务。浏览器只接收完整性核对过的内存文档，不能直接联网。 */
export async function runSyntheticLoopbackObservation(shutdown) {
    if (process.platform !== 'darwin')
        throw Error('loopback-offline-browser-unsupported');
    const signal = AbortSignal.any([AbortSignal.timeout(18000), ...(shutdown ? [shutdown] : [])]);
    const bytes = await fetchOwned(signal);
    signal.throwIfAborted();
    const dir = await mkdtemp('/private/tmp/testops-loopback-');
    try {
        const home = join(dir, 'home'), tmp = join(dir, 'tmp'), wrapper = join(dir, 'chrome');
        await mkdir(home, { mode: 0o700 });
        await mkdir(tmp, { mode: 0o700 });
        await writeFile(wrapper, "#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1) (allow default) (deny network* (local ip \"*:*\") (remote ip \"*:*\") )' '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \"$@\"\n", { flag: 'wx', mode: 0o700 });
        const browser = await chromium.launch({ executablePath: wrapper, timeout: 8000, env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' }, args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'] });
        const abort = () => { void browser.close().catch(() => { }); };
        signal.addEventListener('abort', abort, { once: true });
        try {
            signal.throwIfAborted();
            const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false });
            let violations = 0;
            await ctx.route('**/*', r => { violations++; return r.abort(); });
            await ctx.routeWebSocket('**/*', s => { violations++; return s.close(); });
            const page = await ctx.newPage();
            page.setDefaultTimeout(2500);
            ctx.on('page', p => { violations++; void p.close().catch(() => { }); });
            page.on('download', d => { violations++; void d.cancel().catch(() => { }); });
            const url = 'data:text/html;base64,' + bytes.toString('base64');
            await page.goto(url, { waitUntil: 'load' });
            const sessionId = randomUUID(), control = page.getByLabel('交接方式', { exact: true }), field = page.getByLabel('配送地点', { exact: true });
            const snap = async () => {
                signal.throwIfAborted();
                if (violations || page.url() !== url || await field.count() !== 1 || await control.count() !== 1)
                    throw Error('loopback-observation-boundary');
                const state = { label: await page.locator('label[for=addr]').innerText(), isVisible: await field.isVisible(), required: await field.evaluate(el => el.required) };
                return { ...state, stateDigest: digest(JSON.stringify(state)), observationId: randomUUID() };
            };
            const first = await snap();
            await control.selectOption({ label: '配送' });
            const last = await snap();
            if (violations || first.isVisible || first.required || !last.isVisible || !last.required)
                throw Error('loopback-transition-missing');
            const viewport = await page.evaluate(() => { const w = globalThis; return { innerWidth: w.innerWidth, innerHeight: w.innerHeight, devicePixelRatio: w.devicePixelRatio }; });
            const configured = page.viewportSize();
            if (!configured || viewport.innerWidth !== configured.width || viewport.innerHeight !== configured.height || !Number.isFinite(viewport.devicePixelRatio) || viewport.devicePixelRatio <= 0)
                throw Error('loopback-viewport-mismatch');
            signal.throwIfAborted();
            return { sessionId, browserVersion: browser.version(), viewport, source: 'owned-loopback-http-to-offline-chrome', httpRequests: 1, browserNetworkRequests: 0, documentDigest: digest(bytes), documentBytes: bytes.length, observations: [first, last], transitions: [{ from: first.observationId, to: last.observationId, fromState: first.stateDigest, toState: last.stateDigest, action: '选择配送' }], closed: true, executionAuthorized: false, formalPassed: 0 };
        }
        finally {
            signal.removeEventListener('abort', abort);
            await browser.close();
        }
    }
    finally {
        await rm(dir, { recursive: true, force: true });
    }
}
