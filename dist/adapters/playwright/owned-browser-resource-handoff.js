import { execFile } from 'node:child_process';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';
const origin = 'https://synthetic.test.invalid';
const source = [
    ['/', 'text/html; charset=utf-8', '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><link rel="icon" href="data:,"><link rel="stylesheet" href="/style.css"><main><button type="button">查阅状态</button><output aria-live="polite">未读取</output></main><script src="/app.js" defer></script>'],
    ['/style.css', 'text/css; charset=utf-8', 'main{display:grid;gap:13px}'],
    ['/app.js', 'text/javascript; charset=utf-8', "document.querySelector('button').onclick=async()=>{const v=await (await fetch('/state.json')).json();document.querySelector('output').textContent=v.label;history.replaceState(null,'','#state')}"],
    ['/state.json', 'application/json; charset=utf-8', '{"label":"合成就绪"}'],
];
const hash = (b) => createHash('sha256').update(b).digest('hex');
const die = () => { throw new Error('owned-resource-handoff-denied'); };
const rows = source.map(([path, type, body]) => ({ path, type, body, size: Buffer.byteLength(body), digest: hash(body) }));
// 子进程只得到服务端口及一条清单项，不持有整个应用、浏览器资料或任何用户凭证。
const worker = `
const http=require('node:http'),crypto=require('node:crypto'),fs=require('node:fs');
const m=JSON.parse(process.argv[1]), port=Number(process.argv[2]), credential=fs.readFileSync(0,'utf8');
const q=http.get({host:'127.0.0.1',port,path:m.path,agent:false,headers:{'x-owned-session':credential},timeout:1500},r=>{
  if(r.statusCode!==200||r.headers.location||r.headers['content-type']!==m.type||r.headers['content-length']!==String(m.size)){q.destroy(Error('metadata'));return}
  const a=[];let n=0;
  r.on('data',b=>{n+=b.length;if(n>m.size){q.destroy(Error('size'));return}a.push(b)});
  r.on('error',()=>{process.exitCode=1});
  r.on('end',()=>{const b=Buffer.concat(a);if(n!==m.size||crypto.createHash('sha256').update(b).digest('hex')!==m.digest)process.exitCode=1;else process.stdout.write(b.toString('base64'))});
});
q.on('error',()=>{process.exitCode=1});q.on('timeout',()=>q.destroy(Error('timeout')));
`;
const resourceType = ['document', 'stylesheet', 'script', 'fetch'];
/** 内部自有服务；不接受外部目标、外部路径、脚本或清单。调用者只能在本会话逐条消费固定资源。 */
export async function withOwnedHandoffTransport(use) {
    if (process.platform !== 'darwin')
        return die();
    const token = randomBytes(32).toString('hex'), served = new Set(), pulled = new Set();
    let serverRequests = 0, mediatorRequests = 0, bytes = 0, invalid = false, live = true;
    const server = createServer((q, r) => {
        serverRequests++;
        const row = rows.find(x => x.path === q.url), auth = q.headers['x-owned-session'];
        if (!live || !row || q.method !== 'GET' || typeof auth !== 'string' || auth.length !== token.length ||
            !timingSafeEqual(Buffer.from(auth), Buffer.from(token)) || served.has(row.path) || serverRequests > 4) {
            invalid = true;
            r.writeHead(403);
            r.end();
            return;
        }
        served.add(row.path);
        r.writeHead(200, { 'content-type': row.type, 'content-length': row.size, 'cache-control': 'no-store' });
        r.end(row.body);
    });
    try {
        await new Promise((res, rej) => { server.once('error', rej); server.listen(0, '127.0.0.1', res); });
        const addr = server.address();
        if (!addr || typeof addr === 'string')
            return die();
        const deadline = performance.now() + 15000, profile = '(version 1)(allow default)(deny network*)(allow network-outbound (remote ip "localhost:' + addr.port + '"))';
        const pull = async (req) => {
            const i = rows.findIndex(x => req.url === origin + x.path), row = rows[i];
            if (!live || invalid || !row || req.method !== 'GET' || req.resourceType !== resourceType[i] || pulled.has(row.path) || performance.now() >= deadline ||
                bytes + row.size > 2048 || (i > 0 && !pulled.has('/')) || (i === 3 && !pulled.has('/app.js'))) {
                invalid = true;
                return die();
            }
            pulled.add(row.path);
            mediatorRequests++;
            bytes += row.size;
            const m = { path: row.path, type: row.type, size: row.size, digest: row.digest };
            const body = await new Promise((resolve, reject) => {
                const c = execFile('/usr/bin/sandbox-exec', ['-p', profile, process.execPath, '-e', worker, JSON.stringify(m), String(addr.port)], { timeout: 2500, killSignal: 'SIGKILL', maxBuffer: 4096, env: { PATH: '/usr/bin:/bin' } }, (err, out) => err ? reject(Error('mediator-transfer-failed')) : resolve(Buffer.from(out, 'base64')));
                c.stdin?.on('error', reject);
                c.stdin?.end(token);
            });
            if (!live || invalid || performance.now() >= deadline || body.length !== row.size || hash(body) !== row.digest)
                return die();
            return { body, contentType: row.type };
        };
        const outcome = await use(pull);
        if (invalid || served.size !== pulled.size || serverRequests !== mediatorRequests)
            return die();
        return { outcome, mediatorHttpRequests: mediatorRequests, serverRequests, transferredBytes: bytes };
    }
    finally {
        live = false;
        if (server.listening)
            await new Promise((res, rej) => { server.close(e => e ? rej(e) : res()); server.closeAllConnections(); });
    }
}
async function bind(context, pull, mark, count) {
    let routed = 0, bad = false;
    mark('new-page');
    const page = await context.newPage();
    context.on('page', other => { bad = true; void other.close().catch(() => { }); });
    page.on('download', d => { bad = true; void d.cancel().catch(() => { }); });
    await context.routeWebSocket('**/*', s => { bad = true; return s.close(); });
    await context.route('**/*', async (route) => {
        count();
        const req = route.request();
        try {
            if (bad || req.frame() !== page.mainFrame() || req.redirectedFrom() || req.postData() !== null)
                return die();
            const { body, contentType } = await pull({ url: req.url(), method: req.method(), resourceType: req.resourceType() });
            routed++;
            await route.fulfill({ status: 200, contentType, body, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
                    'content-security-policy': "default-src 'none';script-src 'self';style-src 'self';connect-src 'self';img-src data:;base-uri 'none';form-action 'none';frame-src 'none'" } });
        }
        catch {
            bad = true;
            await route.abort().catch(() => { });
        }
    });
    mark('document-and-subresources');
    await page.goto(origin + '/', { waitUntil: 'load', timeout: 4000 });
    const gap = await page.locator('main').evaluate(e => globalThis.getComputedStyle(e).gap);
    if (gap !== '13px')
        return die();
    const action = page.getByRole('button', { name: '查阅状态', exact: true }), output = page.locator('output');
    if (await action.count() !== 1 || await output.textContent() !== '未读取')
        return die();
    mark('async-action');
    await action.click({ timeout: 2000 });
    await page.waitForURL(origin + '/#state', { timeout: 3000 });
    if (await output.textContent() !== '合成就绪' || bad || routed !== 4)
        return die();
    return { routed, cssComputed: true, asyncStateChanged: true };
}
/** 专用 Chrome Headless Shell + 原生沙箱 + 系统禁 IP；失败时不改用弱模式。 */
export async function probeOwnedBrowserResourceHandoff() {
    if (arguments.length)
        return die();
    const base = { productionHttp: 'blocked', filesystemIsolation: 'unverified', executionAuthorized: false, formalExecution: false,
        nativeSandboxRequested: true, backend: 'chrome-headless-shell-1255', directBrowserHttp: 'not-measured', externalTargets: false };
    if (process.platform !== 'darwin' || process.arch !== 'arm64')
        return { ...base, status: 'unsupported' };
    const executable = join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell');
    let stage = 'locate-browser', browser, browserResourceRequests = 0;
    const root = await mkdtemp('/private/tmp/testops-owned-handoff-');
    try {
        if (await realpath(executable) !== executable)
            return die();
        // 本平台安装的固定工程构件指纹，不作为一般版本的供应链证明。
        const fingerprint = createHash('sha256');
        let executableBytes = 0;
        for await (const block of createReadStream(executable)) {
            if (!Buffer.isBuffer(block) || (executableBytes += block.byteLength) > 179825568)
                return die();
            fingerprint.update(block);
        }
        if (executableBytes !== 179825568 || fingerprint.digest('hex') !== '605805a90bbf1ed37d35929c086a829a7b4e67d4324032e813853de61d0b7170') {
            return { ...base, status: 'blocked', stage: 'browser-component-drift', browserResourceRequests: 0 };
        }
        const tmp = join(root, 'tmp'), home = join(root, 'home'), wrapper = join(root, 'chrome');
        await mkdir(tmp, { mode: 0o700 });
        await mkdir(home, { mode: 0o700 });
        if (!/^\/[a-zA-Z0-9_./-]+$/u.test(executable))
            return die();
        await writeFile(wrapper, "#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network* (local ip \"*:*\") (remote ip \"*:*\"))' '" + executable + "' \"$@\"\n", { mode: 0o700, flag: 'wx' });
        const transfer = await withOwnedHandoffTransport(async (pull) => {
            try {
                stage = 'launch';
                browser = await chromium.launch({ executablePath: wrapper, chromiumSandbox: true, timeout: 6000, env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' },
                    args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'] });
                if (browser.version() !== '159.0.8154.6')
                    return die();
                stage = 'browser-session';
                const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
                stage = 'browser-handoff';
                const out = await bind(ctx, pull, v => { stage = v; }, () => { browserResourceRequests++; });
                return { status: 'observed', ...out };
            }
            catch (e) {
                return { status: 'blocked', cause: e instanceof Error && /clos(ed|ing)|crash/i.test(e.message) ? 'browser-closed' : 'unavailable' };
            }
            finally {
                await browser?.close().catch(() => { });
            }
        });
        return { ...base, stage, browserResourceRequests, ...transfer };
    }
    catch {
        return { ...base, status: 'blocked', stage, browserResourceRequests };
    }
    finally {
        await rm(root, { recursive: true, force: true });
    }
}
