import { chromium } from 'playwright-core';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
/** 分类仅披露阻塞阶段，不把底层浏览器命令行或诊断日志写入证据。 */
export class FixedPageUnavailable extends Error {
    constructor() { super('formal-ui-runtime-page-unavailable'); this.name = 'FixedPageUnavailable'; }
}
/** 内部离线夹具执行器；不从 CLI 或 MCP 接收页面字节。 */
export async function withFixedDocument(bytes, signal, use, formal) {
    if (process.platform !== 'darwin')
        throw Error('lab-platform-unavailable');
    const dir = await mkdtemp('/private/tmp/testops-loopback-');
    try {
        const home = join(dir, 'home'), tmp = join(dir, 'tmp'), wrapper = join(dir, 'chrome');
        await mkdir(home, { mode: 0o700 });
        await mkdir(tmp, { mode: 0o700 });
        await writeFile(wrapper, "#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1) (allow default) (deny network* (local ip \"*:*\") (remote ip \"*:*\") )' '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \"$@\"\n", { flag: 'wx', mode: 0o700 });
        if (formal && !['1440x900', '768x1024', '390x844', '1280x720'].includes(formal.width + 'x' + formal.height))
            throw Error('lab-viewport-policy');
        const browser = await chromium.launch({ ...formal && { chromiumSandbox: true }, executablePath: wrapper, timeout: 8000, env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' }, args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'] });
        const abort = () => { void browser.close().catch(() => { }); };
        signal.addEventListener('abort', abort, { once: true });
        try {
            signal.throwIfAborted();
            const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: { width: formal?.width ?? 1280, height: formal?.height ?? 720 }, ...formal && { locale: 'zh-CN', reducedMotion: 'reduce', colorScheme: 'light' }, deviceScaleFactor: 1 });
            let violations = 0;
            await ctx.route('**/*', r => { violations++; return r.abort(); });
            await ctx.routeWebSocket('**/*', s => { violations++; return s.close(); });
            const page = await ctx.newPage().catch((error) => { if (formal?.beforeNavigate)
                throw new FixedPageUnavailable(); throw error; });
            page.setDefaultTimeout(2500);
            ctx.on('page', p => { violations++; void p.close().catch(() => { }); });
            page.on('download', d => { violations++; void d.cancel().catch(() => { }); });
            if (formal?.beforeNavigate) {
                // 只对当前空白页做准入；检查失败前不读取夹具、不消费许可。
                const blank = () => { signal.throwIfAborted(); if (violations || page.isClosed() || page.url() !== 'about:blank' || page.frames().length !== 1 || ctx.pages().length !== 1)
                    throw Error('lab-blank-admission'); };
                blank();
                const shape = await page.evaluate(() => { const w = globalThis; return [w.innerWidth, w.innerHeight, w.devicePixelRatio]; });
                if (shape[0] !== formal.width || shape[1] !== formal.height || shape[2] !== 1)
                    throw Error('lab-viewport-mismatch');
                blank();
                await formal.beforeNavigate(browser.version());
                blank();
            }
            const url = 'data:text/html;base64,' + bytes.toString('base64');
            await page.goto(url, { waitUntil: 'load' });
            const browserVersion = browser.version(), viewport = await page.evaluate(() => {
                const w = globalThis;
                return { width: w.innerWidth, height: w.innerHeight, dpr: w.devicePixelRatio };
            });
            if (viewport.width !== (formal?.width ?? 1280) || viewport.height !== (formal?.height ?? 720) || viewport.dpr !== 1)
                throw Error('lab-viewport-mismatch');
            const boundary = () => { signal.throwIfAborted(); if (violations || page.url() !== url)
                throw Error('lab-observation-boundary'); };
            const result = await use(page, browserVersion, viewport, boundary);
            boundary();
            return result;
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
