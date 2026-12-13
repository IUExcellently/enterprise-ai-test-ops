import { createHash } from 'node:crypto';
import { preflightFormalUi } from '../../core/ui-reference/formal-preflight.js';
import { reviewedFixtureBytes } from '../playwright/reviewed-dispatch-assets.js';
import { observeLiveUiSession } from '../playwright/ui-live-session.js';
const deny = () => { throw Error('protected-browser-task-rejected'); };
const sha = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
/** 受信宿主内的任务处理器。消费者无浏览器句柄，不接受 URL、脚本或文件路径。 */
export async function runProtectedBrowserTask(host, task, inputs, shutdown, blankAdmitted) {
    const t = Object.freeze({ ...task });
    if (Object.keys(t).sort().join(',') !== 'permit,plan,policy,target,task,timeoutMs' || !/^([a-f0-9]{32})$/u.test(t.task) ||
        ![t.plan, t.permit, t.policy].every(v => typeof v === 'string' && /^sha256:[0-9a-f]{64}$/u.test(v)) || t.target !== 'synthetic-personnel-search' ||
        !Number.isSafeInteger(t.timeoutMs) || t.timeoutMs < 1 || t.timeoutMs > 30000)
        return deny();
    const signal = AbortSignal.any([shutdown, AbortSignal.timeout(t.timeoutMs)]);
    signal.throwIfAborted();
    host.verifyTask(t);
    const plan = preflightFormalUi(inputs), render = plan.context.render;
    if (plan.pins.planDigest !== t.plan || plan.pins.evidencePolicyDigest !== t.policy || plan.targetId !== t.target || t.timeoutMs > plan.maxDurationMs)
        return deny();
    const bytes = reviewedFixtureBytes(plan.mode, t.target);
    if (sha(bytes) !== plan.pins.targetDigest)
        return deny();
    const url = 'data:text/html;base64,' + bytes.toString('base64');
    return host.withBrowser(signal, async (browser) => {
        const bound = () => { signal.throwIfAborted(); host.verifyBoundary(browser, t); if (!browser.isConnected() || 'chromium-' + browser.version() !== render.browser)
            return deny(); };
        bound();
        if (browser.contexts().length)
            return deny();
        let ctx, drift = false;
        const abort = () => { if (ctx)
            void ctx.close().catch(() => { }); };
        signal.addEventListener('abort', abort, { once: true });
        try {
            ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: { width: render.width, height: render.height },
                deviceScaleFactor: 1, colorScheme: 'light', reducedMotion: 'reduce', locale: 'zh-CN' });
            bound();
            await ctx.route('**/*', route => { drift = true; return route.abort(); });
            await ctx.routeWebSocket('**/*', socket => { drift = true; return socket.close(); });
            const page = await ctx.newPage(), frame = page.mainFrame();
            ctx.on('page', () => { drift = true; });
            page.on('download', () => { drift = true; });
            page.on('frameattached', () => { drift = true; });
            const guard = () => {
                bound();
                if (drift || !ctx || ctx.browser() !== browser || browser.contexts().length !== 1 || browser.contexts()[0] !== ctx ||
                    page.isClosed() || ctx.pages().length !== 1 || ctx.pages()[0] !== page || page.mainFrame() !== frame || page.frames().length !== 1)
                    return deny();
            };
            guard();
            if (page.url() !== 'about:blank')
                return deny();
            const shape = await page.evaluate(() => { const w = globalThis; return [w.innerWidth, w.innerHeight, w.devicePixelRatio]; });
            guard();
            if (shape.length !== 3 || shape[0] !== render.width || shape[1] !== render.height || shape[2] !== 1 || page.url() !== 'about:blank')
                return deny();
            // 此回调仅存在于宿主内，不从任务帧接受。前后复核同一空白页面，不传出 Page 句柄。
            blankAdmitted?.();
            guard();
            if (page.url() !== 'about:blank')
                return deny();
            let navigations = 0;
            page.on('framenavigated', f => { if (f !== frame || f.url() !== url || ++navigations !== 1)
                drift = true; });
            await page.goto(url, { waitUntil: 'load', timeout: t.timeoutMs });
            guard();
            if (navigations !== 1 || page.url() !== url)
                return deny();
            const result = await observeLiveUiSession(page, signal, guard, inputs);
            guard();
            if (result.targetDigest !== plan.pins.targetDigest || preflightFormalUi(inputs).pins.planDigest !== t.plan)
                return deny();
            return { task: t.task, observed: result.observed, targetDigest: result.targetDigest, formalReady: false, nativeRun: null, evidenceCount: 0 };
        }
        finally {
            signal.removeEventListener('abort', abort);
            if (ctx)
                await ctx.close();
        }
    });
}
