// 安装版固定合成夹具：沿用示例目录的“打开、选中、只读核对”及北风错选语义。
// 它不是企业站点、通用脚本沙箱或整个 Vue 示例的打包版本。
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { accessSync, constants, lstatSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createRequire } from 'node:module';
import { spawnSync } from 'node:child_process';
const reject = (code) => { throw new Error(code); };
const hash = (value) => createHash('sha256').update(value).digest('hex');
const modes = ['healthy', 'wrong-selection', 'restored'];
const jsPath = '/assets/index-selection.js';
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><title>北岸工作台</title></head>
<body><aside aria-label="侧边栏"><strong>北岸工作台</strong><button type="button" id="open">打开示例目录</button></aside><main>
<section id="market" hidden><h1>示例目录</h1><p>为任务选择合适的助手</p><button id="pick" type="button" disabled>选中北风助手</button></section>
<label>输入框<input id="selection" readonly></label></main><script src="${jsPath}"></script></body></html>`;
const script = `'use strict';
const openButton=document.querySelector('#open'),market=document.querySelector('#market'),pick=document.querySelector('#pick'),selection=document.querySelector('#selection');
openButton.addEventListener('click',async()=>{
  market.hidden=false;
  try {
    const response=await fetch('/api/experts',{credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer'});
    if(!response.ok)return;
    const items=await response.json(),north=items.find(item=>item.id==='north'&&item.name==='北风助手');
    if(!north||typeof north.selectionLabel!=='string')return;
    pick.addEventListener('click',()=>{selection.value=north.selectionLabel;},{once:true});pick.disabled=false;
  } catch {pick.disabled=true;}
},{once:true});`;
const api = (mode) => JSON.stringify([
    { id: 'north', name: '北风助手', selectionLabel: mode === 'wrong-selection' ? '南风助手' : '北风助手' },
    { id: 'south', name: '南风助手', selectionLabel: '南风助手' },
]);
const resources = [{ path: '/', sha256: hash(html) }, { path: jsPath, sha256: hash(script) }];
const fixtureHash = (mode) => 'sha256:' + hash(JSON.stringify({
    version: 1, fixture: 'packaged-north-selection', mode, resources, apiSha256: hash(api(mode)),
}));
export function getTableConsumerFixture() {
    return { allowedAssets: resources.map(pin => ({ ...pin })),
        fixtureDigests: [fixtureHash('healthy'), fixtureHash('wrong-selection'), fixtureHash('restored')] };
}
export async function openTableConsumerViewport({ origin, fixtureDigest, configuration, signal }) {
    signal.throwIfAborted();
    const mode = modes.find(value => fixtureHash(value) === fixtureDigest);
    const match = /^http:\/\/127\.0\.0\.1:([1-9]\d{0,4})$/u.exec(origin);
    const port = Number(match?.[1]);
    if (!mode || !match || port < 1024 || port > 65535 || !['desktop', 'mobile'].includes(configuration))
        return reject('table-fixture-input-rejected');
    const data = api(mode);
    let denied = false, apiReads = 0, rootReads = 0, scriptReads = 0;
    const server = createServer({ maxHeaderSize: 4096, requestTimeout: 4000, headersTimeout: 4000 }, (req, res) => {
        const headers = { Connection: 'close', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
            'Content-Security-Policy': "default-src 'none'; script-src 'self'; img-src data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" };
        if (signal.aborted || req.socket.remoteAddress !== '127.0.0.1' || req.headers.host !== '127.0.0.1:' + port ||
            req.method !== 'GET' || req.headers.authorization || req.headers.cookie || req.headers['transfer-encoding'] ||
            req.headers['content-length'] !== undefined && req.headers['content-length'] !== '0') {
            denied = true;
            res.writeHead(403, headers).end();
            return;
        }
        if (req.url === '/' && ++rootReads === 1) {
            res.writeHead(200, { ...headers, 'Content-Type': 'text/html; charset=utf-8' }).end(html);
            return;
        }
        if (req.url === jsPath && ++scriptReads === 1) {
            res.writeHead(200, { ...headers, 'Content-Type': 'text/javascript; charset=utf-8' }).end(script);
            return;
        }
        if (req.url === '/api/experts' && ++apiReads === 1) {
            res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8' }).end(data);
            return;
        }
        denied = true;
        res.writeHead(404, headers).end();
    });
    server.maxConnections = 8;
    server.on('clientError', (_e, socket) => { denied = true; socket.destroy(); });
    server.on('upgrade', (_req, socket) => { denied = true; socket.destroy(); });
    server.on('connect', (_req, socket) => { denied = true; socket.destroy(); });
    await new Promise((resolve, rejectListen) => {
        server.once('error', rejectListen);
        server.listen({ host: '127.0.0.1', port, exclusive: true }, () => { server.off('error', rejectListen); resolve(); });
    });
    let closed;
    const stop = () => {
        if (!closed)
            closed = new Promise((resolve, rejectStop) => {
                server.close(error => { if (error)
                    rejectStop(error);
                else
                    resolve(); });
                server.closeAllConnections();
            });
        return closed;
    };
    const abort = () => { void stop().catch(() => { denied = true; }); };
    server.on('error', () => { denied = true; abort(); });
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) {
        await stop();
        signal.throwIfAborted();
    }
    return { identity: 'table-fixture-' + randomUUID(), ownsListener() {
            const address = server.address();
            return !denied && !signal.aborted && server.listening && address !== null && typeof address !== 'string' &&
                address.address === '127.0.0.1' && address.port === port;
        }, async close() {
            signal.removeEventListener('abort', abort);
            await stop();
            if (denied || rootReads !== 1 || scriptReads !== 1 || apiReads !== 1)
                reject('table-fixture-request-scope-unconfirmed');
        } };
}
const chromeBundle = '/Applications/Google Chrome.app';
const executable = chromeBundle + '/Contents/MacOS/Google Chrome';
const engineVersion = '1.65.2';
const commandEnv = { PATH: '/usr/bin:/bin', LANG: 'C' };
export function describeTableConsumerBrowser() {
    if (process.platform !== 'darwin')
        return reject('table-browser-platform-unverified');
    const meta = JSON.parse(readFileSync(createRequire(import.meta.url).resolve('playwright-core/package.json'), 'utf8'));
    if (!meta || typeof meta !== 'object' || !('version' in meta) || meta.version !== engineVersion)
        return reject('table-browser-engine-version-mismatch');
    if (realpathSync(executable) !== executable || !lstatSync(executable).isFile())
        return reject('table-browser-installation-unverified');
    accessSync(executable, constants.X_OK);
    const version = spawnSync('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', chromeBundle + '/Contents/Info.plist'], { encoding: 'utf8', env: commandEnv, timeout: 4000, maxBuffer: 4096 });
    const ver = version.stdout?.trim();
    if (version.status !== 0 || !ver || !/^\d{1,4}(?:\.\d{1,8}){3}$/u.test(ver))
        return reject('table-browser-version-unverified');
    const signature = spawnSync('/usr/bin/codesign', ['--verify', '-R=anchor apple generic and identifier "com.google.Chrome" and certificate leaf[subject.OU] = "EQHXZ8M8AV"', chromeBundle], { encoding: 'utf8', env: commandEnv, timeout: 20000, maxBuffer: 8192 });
    if (signature.status !== 0)
        return reject('table-browser-signature-unverified');
    if (lstatSync(executable).size > 16 * 1024 * 1024)
        return reject('table-browser-executable-over-limit');
    return { browser: 'Google Chrome', version: ver, executable, executableSha256: hash(readFileSync(executable)), engine: 'playwright-core', engineVersion };
}
export async function launchTableConsumerBrowser({ workDirectory, signal, expectedBrowser }) {
    signal.throwIfAborted();
    const current = describeTableConsumerBrowser();
    if (!expectedBrowser || Object.keys(current).some(key => current[key] !== expectedBrowser[key]))
        return reject('table-browser-approved-binding-drift');
    if (realpathSync(workDirectory) !== workDirectory || !lstatSync(workDirectory).isDirectory() ||
        (lstatSync(workDirectory).mode & 0o077) !== 0)
        return reject('table-browser-work-directory-unverified');
    // 不继承调试录制、外部浏览器连接或注入选项；产品运行时必须来自可信操作系统账户。
    if (Object.keys(process.env).some(k => /^(?:PWDEBUG$|PW_TEST_|PW_CODEGEN_|PW_TRACE_|DEBUG$|NODE_OPTIONS$|NODE_V8_COVERAGE$)/u.test(k) && process.env[k]))
        return reject('table-browser-debug-environment');
    const { chromium } = await import('playwright-core');
    signal.throwIfAborted();
    const runtime = mkdtempSync(join(realpathSync(tmpdir()), 'ai-testops-chrome-'));
    let browser, closing;
    const cleanup = () => {
        if (!closing)
            closing = (async () => {
                await browser?.close();
                // 无法确认关闭时保留临时运行目录，不吞异常或扫描历史资料。
                // 只清理这个调用独占分配的浏览器缓存，证据/诊断目录留给严格白名单核验。
                if (realpathSync(runtime) !== runtime)
                    return reject('table-browser-cleanup-unconfirmed');
                rmSync(runtime, { recursive: true, force: false });
            })();
        return closing;
    };
    const abort = () => { if (browser)
        void cleanup().catch(() => { }); };
    signal.addEventListener('abort', abort, { once: true });
    try {
        mkdirSync(join(runtime, 'home'), { mode: 0o700 });
        mkdirSync(join(runtime, 'temp'), { mode: 0o700 });
        // 普通 launch 使用 Playwright 自建临时配置，不连接日常 Chrome；每个视口再创建无痕上下文。
        browser = await chromium.launch({
            executablePath: current.executable, headless: true, chromiumSandbox: true, timeout: 12000,
            artifactsDir: workDirectory, downloadsPath: workDirectory, tracesDir: workDirectory,
            args: ['--disable-background-networking', '--disable-sync', '--disable-extensions', '--disable-breakpad',
                '--disable-crash-reporter', '--disable-crashpad-for-testing', '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
            env: { ...commandEnv, HOME: join(runtime, 'home'), TMPDIR: join(runtime, 'temp') },
        });
        if (browser.version() !== current.version)
            return reject('table-browser-live-version-mismatch');
        signal.throwIfAborted();
        const owned = browser;
        return { engineVersion, browser: {
                newContext: owned.newContext.bind(owned), version: owned.version.bind(owned),
                async close() { signal.removeEventListener('abort', abort); await cleanup(); },
            } };
    }
    catch (error) {
        signal.removeEventListener('abort', abort);
        await cleanup();
        throw error;
    }
}
