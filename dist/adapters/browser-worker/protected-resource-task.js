import { createHash } from 'node:crypto';
import { withOwnedHandoffTransport } from '../playwright/owned-browser-resource-handoff.js';
const origin = 'https://synthetic.test.invalid';
const rows = [
    ['/', 'document', 'text/html; charset=utf-8', 266, 'a499f886e214de79d55347b1d5112fe6e519d68aa91a9bdfb278b0811837910d'],
    ['/style.css', 'stylesheet', 'text/css; charset=utf-8', 27, '8bdbe783279ecaeb9b48677642757032c8f85064c84c121c7cfe0f1af785bcce'],
    ['/app.js', 'script', 'text/javascript; charset=utf-8', 193, 'b9fe71324848d6a31195e0c7f7c19b539462a6cf88b7126e62510285d4f165bf'],
    ['/state.json', 'fetch', 'application/json; charset=utf-8', 24, '7bfc1d0b26d2d83c2451678998ef17b222fb9d94dace0f31e302e0ca6abc90ec'],
];
const hash = (b) => createHash('sha256').update(b).digest('hex');
const fail = () => { throw Error('protected-resource-task-rejected'); };
export const protectedResourceContract = Object.freeze({
    target: 'synthetic-resource-handoff', plan: 'sha256:' + hash(JSON.stringify({ version: 1, origin, rows, action: 'read-state', viewport: [1280, 720, 1] })),
    policy: 'sha256:' + hash('owned-handoff-v1:GET:4:510:no-save:no-browser-network:no-screenshot'),
});
/** 只在已核验的真实进程内供宿主调用；不返回原文、正文、DOM 或截图。 */
export async function runProtectedResourceTask(host, task, shutdown) {
    const t = Object.freeze({ ...task });
    if (Object.keys(t).sort().join(',') !== 'permit,plan,policy,target,task,timeoutMs' || !/^[a-f0-9]{32}$/u.test(t.task) ||
        !/^sha256:[a-f0-9]{64}$/u.test(t.permit) || t.target !== protectedResourceContract.target || t.plan !== protectedResourceContract.plan ||
        t.policy !== protectedResourceContract.policy || !Number.isSafeInteger(t.timeoutMs) || t.timeoutMs < 1 || t.timeoutMs > 15000)
        return fail();
    const signal = AbortSignal.any([shutdown, AbortSignal.timeout(t.timeoutMs)]);
    signal.throwIfAborted();
    host.verifyTask(t);
    return host.withBrowser(signal, async (browser) => {
        const bound = () => { signal.throwIfAborted(); host.verifyBoundary(browser, t); if (!browser.isConnected())
            fail(); };
        bound();
        if (browser.contexts().length)
            return fail();
        let ctx;
        const abort = () => { if (ctx)
            void ctx.close().catch(() => { }); };
        signal.addEventListener('abort', abort, { once: true });
        try {
            ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
            bound();
            const context = ctx;
            const page = await context.newPage(), frame = page.mainFrame();
            let invalid = false, firstNav = false, hashNav = false, clicked = false;
            const allowed = new Set(), fulfilled = new Set();
            const guard = () => {
                bound();
                if (invalid || context.browser() !== browser || browser.contexts().length !== 1 || browser.contexts()[0] !== context ||
                    context.pages().length !== 1 || context.pages()[0] !== page || page.isClosed() || page.frames().length !== 1 || page.mainFrame() !== frame)
                    return fail();
            };
            context.on('page', () => { invalid = true; });
            page.on('frameattached', () => { invalid = true; });
            page.on('download', item => { invalid = true; void item.cancel().catch(() => { }); });
            page.on('framenavigated', f => {
                if (f === frame && !firstNav && f.url() === origin + '/')
                    firstNav = true;
                else if (f === frame && firstNav && clicked && !hashNav && f.url() === origin + '/#state')
                    hashNav = true;
                else
                    invalid = true;
            });
            guard();
            if (page.url() !== 'about:blank')
                return fail();
            const viewport = await page.evaluate(() => { const w = globalThis; return [w.innerWidth, w.innerHeight, w.devicePixelRatio]; });
            if (viewport.join(':') !== '1280:720:1')
                return fail();
            guard();
            await context.routeWebSocket('**/*', ws => { invalid = true; return ws.close(); });
            const transport = host.withApprovedOwnedHandoff?.bind(host) ?? withOwnedHandoffTransport;
            const transfer = await transport(async (pull) => {
                await context.route('**/*', async (route) => {
                    try {
                        guard();
                        const req = route.request(), url = req.url(), method = req.method(), resourceType = req.resourceType();
                        const row = rows.find(r => origin + r[0] === url && r[1] === resourceType);
                        if (req.frame() !== frame || req.redirectedFrom() || req.postData() !== null || method !== 'GET' || !row || allowed.has(url) ||
                            (resourceType === 'fetch' && !clicked) || (!allowed.size && resourceType !== 'document'))
                            return fail();
                        allowed.add(url);
                        const { body, contentType } = await pull({ url, method, resourceType });
                        guard();
                        if (contentType !== row[2] || body.length !== row[3] || hash(body) !== row[4])
                            return fail();
                        await route.fulfill({ status: 200, contentType, body, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff',
                                'content-security-policy': "default-src 'none';script-src 'self';style-src 'self';connect-src 'self';img-src data:;base-uri 'none';form-action 'none';frame-src 'none'" } });
                        fulfilled.add(url);
                    }
                    catch {
                        invalid = true;
                        await route.abort().catch(() => { });
                    }
                });
                guard();
                await page.goto(origin + '/', { waitUntil: 'load', timeout: t.timeoutMs });
                guard();
                if (!firstNav || page.url() !== origin + '/')
                    return fail();
                const gap = await page.locator('main').evaluate(e => globalThis.getComputedStyle(e).gap);
                const button = page.getByRole('button', { name: '查阅状态', exact: true }), output = page.locator('output');
                if (gap !== '13px' || await button.count() !== 1 || await output.count() !== 1 || await output.textContent() !== '未读取')
                    return fail();
                guard();
                clicked = true;
                await button.click({ timeout: t.timeoutMs });
                await page.waitForURL(origin + '/#state', { timeout: t.timeoutMs });
                if (await output.textContent() !== '合成就绪')
                    return fail();
                guard();
                if (!hashNav || fulfilled.size !== 4 || allowed.size !== 4)
                    return fail();
                return { matchedBrowserRequests: 4, fulfilledResources: 4, cssComputed: true, asyncStateChanged: true };
            });
            guard();
            if (transfer.serverRequests !== 4 || transfer.mediatorHttpRequests !== 4 || transfer.transferredBytes !== 510)
                return fail();
            return { ...transfer, task: t.task, directBrowserHttp: 'not-measured', formalReady: false, consumedPermit: false, nativeRun: null, evidenceCount: 0 };
        }
        finally {
            signal.removeEventListener('abort', abort);
            if (ctx)
                await ctx.close();
        }
    });
}
