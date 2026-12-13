import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
/** 独立合成工程探针，不提供目标、脚本或凭证输入，不批准业务执行。 */
export async function probeOwnedChromeHttpBoundary() {
    if (arguments.length)
        throw Error('不接受目标或参数');
    const base = { executionAuthorized: false, filesystemIsolation: 'unverified', productionHttp: 'blocked' };
    if (process.platform !== 'darwin')
        return { ...base, status: 'unsupported' };
    const root = await mkdtemp(join(tmpdir(), 'testops-owned-chrome-'));
    let hits = 0, deniedHits = 0, stage = 'setup', port = 0, other = 0;
    const approved = createServer((req, res) => {
        if (req.method !== 'GET' || req.url !== '/fixture' || hits !== 0) {
            res.writeHead(403);
            res.end();
            return;
        }
        hits++;
        res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'" });
        res.end('<!doctype html><html><title>合成回环</title><p>固定内容</p></html>');
    });
    const denied = createServer((_, res) => { deniedHits++; res.end('unexpected'); });
    let browser;
    try {
        for (const server of [approved, denied]) {
            await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
            const a = server.address();
            if (!a || typeof a === 'string')
                throw Error('fixture-address');
            if (server === approved)
                port = a.port;
            else
                other = a.port;
        }
        const wrapper = join(root, 'chrome'), home = join(root, 'home'), tmp = join(root, 'tmp');
        await mkdir(home);
        await mkdir(tmp);
        // 原生渲染器沙箱保留，外层只允许目标端口的 IP 出站；不开放代理或其他目标。
        const profile = '(version 1)(allow default)(deny network* (local ip "*:*") (remote ip "*:*"))(allow network-outbound (remote ip "localhost:' + port + '"))';
        await writeFile(wrapper, "#!/bin/sh\nexec /usr/bin/sandbox-exec -p '" + profile + "' '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \"$@\"\n", { mode: 0o700, flag: 'wx' });
        stage = 'launch';
        browser = await chromium.launch({ executablePath: wrapper, chromiumSandbox: true, timeout: 6000, env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' }, args: ['--no-proxy-server', '--disable-background-networking', '--disable-component-update', '--disable-sync'] });
        stage = 'new-context';
        const context = await browser.newContext({ serviceWorkers: 'block', acceptDownloads: false });
        stage = 'new-page';
        const page = await context.newPage();
        stage = 'allowed-navigation';
        await page.goto('http://127.0.0.1:' + port + '/fixture', { timeout: 3000, waitUntil: 'domcontentloaded' });
        if (await page.title() !== '合成回环' || hits !== 1)
            throw Error('fixture-not-observed');
        stage = 'denied-navigation';
        let refused = false;
        try {
            await page.goto('http://127.0.0.1:' + other + '/fixture', { timeout: 3000, waitUntil: 'domcontentloaded' });
        }
        catch (e) {
            refused = e instanceof Error && /ERR_(ACCESS|NETWORK_ACCESS)_DENIED/.test(e.message);
        }
        return { ...base, status: refused && deniedHits === 0 ? 'observed' : 'blocked', stage, hits, deniedHits };
    }
    catch (e) {
        const cause = e instanceof Error && /Target.*closed|closed|crash/i.test(e.message) ? 'browser-closed' : e instanceof Error && /timeout/i.test(e.message) ? 'timeout' : 'boundary-unavailable';
        return { ...base, status: 'blocked', stage, cause, hits, deniedHits };
    }
    finally {
        try {
            await browser?.close();
        }
        finally {
            for (const server of [approved, denied])
                if (server.listening)
                    await new Promise(resolve => { server.close(() => resolve()); server.closeAllConnections(); });
            await rm(root, { recursive: true, force: true });
        }
    }
}
