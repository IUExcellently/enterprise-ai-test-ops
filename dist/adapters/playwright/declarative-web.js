import { createHash } from "node:crypto";
import { reviewPlan } from '../../core/generation/plan.js';
import { syntheticHtml } from './synthetic-form.js';
/** 独立视口的受信合成页面观察器；不负责身份授权、启动浏览器或持久化证据。 */
export async function observeDeclarativeWebViewport(browser, input) {
    const { plan, target } = reviewPlan(input.bytes, input.target);
    if (!target || createHash('sha256').update(input.bytes).digest('hex') !== input.expectedPlanSha256)
        throw new Error('review-mismatch');
    const viewport = { width: input.viewport.width, height: input.viewport.height };
    if (!Number.isInteger(viewport.width) || viewport.width < 240 || viewport.width > 1920 ||
        !Number.isInteger(viewport.height) || viewport.height < 240 || viewport.height > 1440)
        throw new Error('invalid-viewport');
    const result = { viewport, outcome: 'error', steps: plan.steps.map(({ op }, i) => ({ index: i + 1, op, status: 'not-run' })) };
    let context, blocked = false, current;
    try {
        context = await browser.newContext({ viewport, javaScriptEnabled: false, serviceWorkers: 'block', acceptDownloads: false, permissions: [] });
        context.setDefaultTimeout(2000);
        context.setDefaultNavigationTimeout(4000);
        const page = await context.newPage();
        let permit = 'GET', expectedBody = '';
        let field = '', maxLength = 0;
        context.on('page', extra => { blocked = true; void extra.close().catch(() => { }); });
        page.on('download', d => { blocked = true; void d.cancel().catch(() => { }); });
        await context.routeWebSocket('**/*', async (ws) => { blocked = true; await ws.close(); });
        await context.route('**/*', async (route) => {
            try {
                const r = route.request(), method = r.method(), body = r.postData();
                if (blocked || !permit || method !== permit || r.url() !== target || r.redirectedFrom() ||
                    !r.isNavigationRequest() || r.resourceType() !== 'document' || r.frame() !== page.mainFrame() ||
                    (method === 'GET' ? body !== null : body !== expectedBody || r.headers()['content-type'] !== 'application/x-www-form-urlencoded'))
                    throw new Error('boundary');
                permit = undefined;
                const html = await syntheticHtml(target, method, body);
                const match = /<input name="(nick|nickname|value)" maxlength="(\d{1,2})">/.exec(html);
                if (!match?.[1] || !match[2] || blocked)
                    throw new Error('boundary');
                field = match[1];
                maxLength = Number(match[2]);
                expectedBody = field + '=';
                await route.fulfill({ status: 200, body: html, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" } });
            }
            catch {
                blocked = true;
                await route.abort().catch(() => { });
            }
        });
        const check = () => { if (blocked || permit !== undefined || page.url() !== target || page.frames().length !== 1)
            throw new Error('boundary'); };
        const initial = await page.goto(target, { waitUntil: 'domcontentloaded' });
        check();
        if (initial?.status() !== 200)
            throw new Error('response');
        for (const [i, s] of plan.steps.entries()) {
            current = result.steps[i];
            check();
            let passed = true;
            const box = () => page.getByRole('textbox', { name: plan.names?.textbox ?? 'Nickname', exact: true });
            if (s.op === 'fill') {
                await box().fill('A'.repeat(s.length));
                expectedBody = field + '=' + 'A'.repeat(Math.min(maxLength, s.length));
            }
            else if (s.op === 'click') {
                permit = 'POST';
                const [response] = await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.getByRole('button', { name: plan.names?.button ?? 'Save', exact: true }).click()]);
                if (response?.status() !== 200)
                    throw new Error('response');
            }
            else if (s.op === 'expect-value') {
                const v = await box().inputValue();
                current.observed = /^A{0,16}$/.test(v) ? v.length : 'unexpected';
                passed = v === 'A'.repeat(s.length);
            }
            else if (s.op === 'expect-text') {
                const v = await page.getByRole('status').textContent();
                current.observed = v === 'Ready' || v === 'Saved' || v === 'Required' ? v : 'unexpected';
                passed = v === s.text;
            }
            check();
            current.status = passed ? 'passed' : 'failed';
            current = undefined;
            if (!passed) {
                result.outcome = 'failed';
                // 仅受信包装器可注入截图回调；计划本身不得指定路径，未捕获不冒充已有证据。
                if (input.onFailure) {
                    try {
                        await input.onFailure(page);
                        result.evidenceCaptured = true;
                    }
                    catch {
                        result.evidenceCaptured = false;
                        result.error = 'evidence-error';
                    }
                }
                break;
            }
        }
        if (result.steps.every(s => s.status === 'passed'))
            result.outcome = 'passed';
    }
    catch {
        if (current)
            current.status = 'error';
        result.outcome = 'error';
        result.error = blocked ? 'boundary-denied' : 'browser-error';
    }
    finally {
        try {
            await context?.close();
        }
        catch {
            result.outcome = 'error';
            result.error = 'cleanup-error';
        }
        if (blocked) {
            result.outcome = 'error';
            result.error = 'boundary-denied';
        }
    }
    return result;
}
