import { createHash } from 'node:crypto';
import { isTableObservation } from '../../core/run/table-evidence.js';
const block = (reason) => ({ outcome: 'blocked', matched: [null, null], reason });
// 仅限由可信上层启动的无头 Google Chrome 和已校验的本地合成服务；不提供任意脚本执行接口。
export async function observeTableCore(browser, input) {
    const mobile = input.configuration === 'mobile', { width, height } = input.viewport, timeout = input.timeoutMs ?? 15000;
    const pins = new Map(input.allowedAssets.map(a => [a.path, a.sha256]));
    if (!/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}\/?$/u.test(input.target) ||
        !['desktop', 'mobile'].includes(input.configuration) || typeof input.allowFailureScreenshot !== 'boolean' ||
        width !== (mobile ? 390 : 1440) || height !== (mobile ? 844 : 900) || !Number.isSafeInteger(timeout) || timeout < 1 || timeout > 90000 ||
        pins.size !== input.allowedAssets.length || pins.size > 16 || !pins.has('/') ||
        [...pins].some(([p, s]) => (p !== '/' && !/^\/assets\/index-[A-Za-z0-9_-]+\.(js|css)$/u.test(p)) || !/^[a-f0-9]{64}$/u.test(s)))
        return block('输入不符合已审核边界');
    let ctx, stopped = false, denied = false, finished = false, apiReads = 0;
    const stop = () => { stopped = true; void ctx?.close().catch(() => { }); };
    const timer = setTimeout(stop, timeout);
    input.signal?.addEventListener('abort', stop, { once: true });
    let result;
    try {
        const origin = new URL(input.target).origin;
        if (typeof input.ownsListener !== 'function' || !input.ownsListener() || input.signal?.aborted)
            return block('已取消');
        ctx = await browser.newContext({ viewport: { width, height }, hasTouch: mobile, isMobile: mobile, deviceScaleFactor: 1, acceptDownloads: false, serviceWorkers: 'block' });
        if (stopped)
            return block('已中止');
        const page = await ctx.newPage();
        ctx.on('page', p => { denied = true; void p.close().catch(() => { }); });
        page.on('download', d => { denied = true; void d.cancel().catch(() => { }); });
        await ctx.routeWebSocket('**/*', async (ws) => { denied = true; await ws.close(); });
        await ctx.route('**/*', async (route) => {
            const req = route.request(), u = new URL(req.url()), api = u.pathname === '/api/experts';
            try {
                if (!input.ownsListener() || finished || req.frame() !== page.mainFrame() || req.method() !== 'GET' || req.postData() !== null ||
                    u.href !== origin + u.pathname || (!api && !pins.has(u.pathname)) || (api && apiReads >= 32))
                    throw Error();
                const r = await route.fetch({ maxRedirects: 0, timeout: Math.min(4000, timeout) });
                try {
                    const type = (r.headers()['content-type'] ?? '').split(';')[0];
                    const allowedTypes = api ? ['application/json'] : u.pathname === '/' ? ['text/html'] : u.pathname.endsWith('.css') ? ['text/css'] : ['text/javascript', 'application/javascript'];
                    if (r.status() !== 200 || !allowedTypes.includes(type ?? '') || r.headers()['set-cookie'])
                        throw Error();
                    const bytes = await r.body();
                    if (bytes.length > (api ? 65536 : 2097152) || (!api && createHash('sha256').update(bytes).digest('hex') !== pins.get(u.pathname)))
                        throw Error();
                    if (api)
                        apiReads++;
                    await route.fulfill({ response: r, body: bytes });
                }
                finally {
                    await r.dispose();
                }
            }
            catch {
                denied = true;
                await route.abort().catch(() => { });
            }
        });
        if (!input.ownsListener())
            return block('监听所有权改变');
        await page.goto(origin + '/', { waitUntil: 'networkidle', timeout });
        const { ua, ...dimensions } = await page.evaluate(() => {
            const w = globalThis;
            return { width: w.innerWidth, height: w.innerHeight, dpr: w.devicePixelRatio, touch: w.navigator.maxTouchPoints > 0, scale: w.visualViewport?.scale, ua: w.navigator.userAgent };
        });
        if (denied || dimensions.width !== width || dimensions.height !== height || dimensions.touch !== mobile || dimensions.dpr !== 1 || dimensions.scale !== 1)
            return block('环境或请求不符合计划');
        await page.getByRole('button', { name: '打开示例目录', exact: true }).click({ timeout });
        await page.getByRole('heading', { name: '示例目录', exact: true }).waitFor({ state: 'visible', timeout });
        if (denied)
            return block('请求不符合计划');
        await page.getByRole('button', { name: '选中北风助手', exact: true }).click({ timeout });
        finished = true;
        const field = page.getByRole('textbox', { name: '输入框', exact: true });
        const passed = await field.inputValue({ timeout }) === '北风助手';
        const observation = Buffer.from(JSON.stringify({ version: 1, configuration: input.configuration, dimensions, ua, browser: 'Google Chrome', browserVersion: browser.version(), os: process.platform, mode: 'headless', apiReads, denied: 0, selectionMatched: passed }));
        if (denied || !isTableObservation(observation, { id: input.configuration, width, height, touch: mobile }, passed))
            return block('观测不符合契约');
        const screenshot = !passed && input.allowFailureScreenshot ? await page.screenshot({ animations: 'disabled', timeout }) : undefined;
        result = { outcome: passed ? 'passed' : 'failed', matched: [true, passed], observation, ...(screenshot ? { screenshot } : {}) };
    }
    catch {
        result = block('浏览器中断或无法完成已审核动作');
    }
    finally {
        clearTimeout(timer);
        input.signal?.removeEventListener('abort', stop);
        if (ctx)
            try {
                await ctx.close();
            }
            catch {
                denied = true;
            }
    }
    try {
        if (!input.ownsListener())
            return block('监听所有权改变');
    }
    catch {
        return block('无法证明监听所有权');
    }
    return stopped || denied ? block('中止或请求越界') : result;
}
