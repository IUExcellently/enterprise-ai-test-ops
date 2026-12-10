import { makeWebScenarioReview } from '../../core/generation/web-scenario-review.js';
import { prepareScenarioRouteFence } from '../../core/generation/web-scenario-route-fence.js';
import { observeScenarioLayout } from './web-scenario-layout.js';
import { isWebFailurePng } from '../../core/run/web-evidence-policy.js';
const headers = { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'" };
const MAX_BODY = 2048, MAX_HTML = 256 * 1024;
const shell = '<!doctype html><html><head><title>已接收请求</title></head><body></body></html>';
/**
 * 受信浏览器工作器。只在浏览器里渲染受信合成响应；不会自己访问目标、不做 Chromium 原生网络回退、
 * 不从预审签发运行许可。调用者须以独立授权、轮次账本及已核验夹具提供 transport。
 * 不写文件；只有外层显式传入绑定本次授权的截图接收器才可采集。外层必须独立核对必需证据。
 */
export async function observeWebScenario(browser, input, transport, capture) {
    const review = makeWebScenarioReview(input.planBytes, input.scopeBytes, input.target, input.viewports, input.evidence);
    const viewport = { width: input.viewport.width, height: input.viewport.height };
    if (capture && (input.evidence !== 'failure-screenshot' || capture.planDigest !== review.planDigest ||
        capture.reviewDigest !== review.reviewDigest || capture.viewport.width !== viewport.width || capture.viewport.height !== viewport.height ||
        typeof capture.onFailurePng !== 'function'))
        throw Error('scenario-capture-scope-mismatch');
    if (review.reviewDigest !== input.expectedReviewDigest ||
        !review.viewports.some(v => v.width === viewport.width && v.height === viewport.height) ||
        !Number.isSafeInteger(input.timeoutMs) || input.timeoutMs < 1000 || input.timeoutMs > 90000)
        throw Error('scenario-scope-mismatch');
    const deadline = AbortSignal.timeout(input.timeoutMs);
    const signal = input.cancellation ? AbortSignal.any([deadline, input.cancellation]) : deadline;
    const result = { version: 1, planDigest: review.planDigest, reviewDigest: review.reviewDigest, viewport, outcome: 'indeterminate',
        steps: review.operations.map(o => ({ step: o.step, op: o.op, status: 'not-run' })) };
    let context;
    let denied = false, current;
    // 每个发请求的操作只能拥有一个当前许可；严格顺序由核心路由守卫消费。
    let pending;
    const reject = () => { denied = true; throw Error('scenario-request-denied'); };
    const check = (page) => {
        signal.throwIfAborted();
        if (denied || page.frames().length !== 1)
            reject();
    };
    try {
        signal.throwIfAborted();
        context = await browser.newContext({ viewport, offline: true, javaScriptEnabled: false, serviceWorkers: 'block', acceptDownloads: false, permissions: [] });
        context.setDefaultTimeout(1800);
        context.setDefaultNavigationTimeout(3500);
        const page = await context.newPage();
        context.on('page', extra => { denied = true; void extra.close().catch(() => { }); });
        page.on('download', d => { denied = true; void d.cancel().catch(() => { }); });
        await context.routeWebSocket('**/*', async (w) => { denied = true; await w.close().catch(() => { }); });
        await context.route('**/*', async (r) => {
            const p = pending;
            try {
                check(page);
                const req = r.request(), method = req.method(), url = req.url(), body = req.postData();
                if (!p || (p.redirect !== undefined && !p.allowRedirect) || req.redirectedFrom() || !req.isNavigationRequest() || req.resourceType() !== 'document' ||
                    req.frame() !== page.mainFrame() || (method !== 'GET' && method !== 'POST') ||
                    !p.fence.request({ method, url, topLevel: true }))
                    return reject();
                if (method === 'GET') {
                    if (body !== null)
                        return reject();
                }
                else {
                    if (body === null || !body || Buffer.byteLength(body) > MAX_BODY ||
                        req.headers()['content-type'] !== 'application/x-www-form-urlencoded')
                        return reject();
                    const fields = [...new URLSearchParams(body)];
                    if (!fields.length || fields.length > 12 || new Set(fields.map(([k]) => k)).size !== fields.length ||
                        fields.some(([k, v]) => !/^[a-z][a-z0-9_-]{0,39}$/u.test(k) || v.length > 96 || Array.from(v).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)) ||
                        !transport.allowPost(p.step, fields))
                        return reject();
                }
                // transport 只会收到固定回环 URL、已审方法和它明确允许的表单，不传浏览器凭证或任意头。
                const response = await transport.exchange({ method, url, body, signal });
                check(page);
                if (pending !== p || !p.fence.response(response))
                    return reject();
                if (response.status === 303) {
                    // 绝不将 Location 交给 Chromium。当前文档由固定封套完成，再显式跳一次批准的 GET。
                    p.redirect = new URL(response.location, review.target).href;
                    await r.fulfill({ status: 200, body: shell, headers });
                }
                else {
                    if (typeof response.html !== 'string' || Buffer.byteLength(response.html) > MAX_HTML ||
                        !response.html.startsWith('<!doctype html>'))
                        return reject();
                    await r.fulfill({ status: 200, body: response.html, headers });
                }
            }
            catch {
                denied = true;
                await r.abort().catch(() => { });
            }
        });
        for (const op of review.operations) {
            current = result.steps[op.step - 1];
            check(page);
            if ('page' in op && page.url() !== new URL(op.page, review.target).href)
                reject();
            if (op.op === 'navigate' || op.op === 'submit') {
                const guard = { step: op.step, fence: prepareScenarioRouteFence(review, op.step), redirect: undefined, allowRedirect: false };
                pending = guard;
                if (op.op === 'navigate')
                    await page.goto(new URL(op.request.path, review.target).href, { waitUntil: 'domcontentloaded' });
                else
                    await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.getByRole('button', { name: op.name, exact: true }).click()]);
                check(page);
                if (guard.redirect) {
                    guard.allowRedirect = true;
                    await page.goto(guard.redirect, { waitUntil: 'domcontentloaded' });
                }
                check(page);
                if (!guard.fence.complete(page.url()))
                    reject();
                pending = undefined;
                current.status = 'passed';
            }
            else if (op.op === 'expect-no-horizontal-overflow') {
                const { observation } = await observeScenarioLayout(review, op.step, viewport, page);
                current.layout = observation;
                current.status = observation.status;
            }
            else {
                const node = page.getByRole(op.role, { name: op.name, exact: true });
                if (op.op === 'fill') {
                    await node.fill(op.value);
                    current.status = 'passed';
                }
                else if (op.op === 'select') {
                    await node.selectOption({ value: op.value });
                    current.status = 'passed';
                }
                else {
                    const value = op.op === 'expect-value' ? await node.inputValue() : await node.textContent();
                    const match = value === op.value;
                    current.outcome = match ? 'match' : 'mismatch';
                    current.status = match ? 'passed' : 'failed';
                }
            }
            check(page);
            if (current.status !== 'passed') {
                result.outcome = current.status;
                if (current.status === 'failed' && capture && 'page' in op) {
                    // 仅当前失败断言所在的主文档，默认视口，不落盘。失败事实不依赖于图片是否成功入库。
                    const expectedUrl = new URL(op.page, review.target).href;
                    const checkFrame = () => {
                        check(page);
                        if (page.url() !== expectedUrl || page.viewportSize()?.width !== viewport.width ||
                            page.viewportSize()?.height !== viewport.height)
                            reject();
                    };
                    try {
                        checkFrame();
                        const png = await page.screenshot({ type: 'png', fullPage: false, scale: 'css', timeout: 1800 });
                        checkFrame();
                        if (isWebFailurePng(png, { ...viewport, id: viewport.width + 'x' + viewport.height })) {
                            await capture.onFailurePng({ planDigest: review.planDigest, reviewDigest: review.reviewDigest, viewport: { ...viewport }, step: op.step, png });
                        }
                    }
                    catch { /* 缺图由外层证据门禁阻断；不将失败断言伪装成通过。 */ }
                }
                return result;
            }
            current = undefined;
        }
        result.outcome = 'passed';
        return result;
    }
    catch {
        if (current) {
            current.status = 'indeterminate';
            current.outcome = 'blocked';
        }
        result.outcome = 'indeterminate';
        result.error = signal.aborted ? 'cancelled' : denied ? 'request-denied' : 'browser-error';
        return result;
    }
    finally {
        try {
            await context?.close();
        }
        catch {
            result.outcome = 'indeterminate';
            result.error = 'cleanup-error';
        }
        if (denied && result.error === undefined) {
            result.outcome = 'indeterminate';
            result.error = 'request-denied';
        }
    }
}
