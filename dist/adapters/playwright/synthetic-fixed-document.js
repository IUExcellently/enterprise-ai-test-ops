import { chromium } from 'playwright-core';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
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
            const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: formal ?? { width: 1280, height: 720 }, ...formal && { locale: 'zh-CN', reducedMotion: 'reduce', colorScheme: 'light' }, deviceScaleFactor: 1 });
            let violations = 0;
            await ctx.route('**/*', r => { violations++; return r.abort(); });
            await ctx.routeWebSocket('**/*', s => { violations++; return s.close(); });
            const page = await ctx.newPage();
            page.setDefaultTimeout(2500);
            ctx.on('page', p => { violations++; void p.close().catch(() => { }); });
            page.on('download', d => { violations++; void d.cancel().catch(() => { }); });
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
