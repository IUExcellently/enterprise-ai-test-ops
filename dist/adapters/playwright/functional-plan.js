import { syntheticHtml } from './synthetic-form.js';
import { syntheticTarget } from '../../core/generation/target.js';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
const pageHtml = (status) => '<!doctype html><html lang="en"><title>Profile fixture</title><form method="post"><label>Nickname<input name="nick" maxlength="8"></label><button>Save</button></form><output role="status">' + status + '</output></html>';
/** 单次私有夹具。浏览器只能请求一次性随机路径，测试者不能提供地址、脚本或选择器。 */
export async function exercisePlan(plan, target) {
    const path = '/' + randomUUID();
    let origin = '';
    let browser;
    const server = createServer((req, res) => {
        if (req.url !== path || 'http://' + req.headers.host !== origin || !['GET', 'POST'].includes(req.method ?? '')) {
            res.writeHead(404).end();
            return;
        }
        const send = (status) => res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", 'X-Content-Type-Options': 'nosniff' }).end(pageHtml(status));
        if (req.method === 'GET') {
            send('Ready');
            return;
        }
        if (req.headers['content-type'] !== 'application/x-www-form-urlencoded') {
            res.writeHead(400).end();
            return;
        }
        let body = '';
        req.on('data', (c) => { body += c.toString('ascii'); if (body.length > 32)
            req.destroy(); });
        req.on('end', () => { if (/^nick=A{0,8}$/.test(body))
            send(body === 'nick=' ? 'Required' : 'Saved');
        else
            res.writeHead(400).end(); });
    });
    try {
        if (target !== undefined)
            syntheticTarget(target);
        else {
            await new Promise((ok, bad) => { server.once('error', bad); server.listen(0, '127.0.0.1', ok); });
            const addr = server.address();
            if (!addr || typeof addr === 'string')
                throw new Error('fixture');
            origin = 'http://127.0.0.1:' + addr.port;
        }
        const { chromium } = await import('playwright');
        browser = await chromium.launch({ headless: true, timeout: 10000 });
        const context = await browser.newContext({ acceptDownloads: false, serviceWorkers: 'block', javaScriptEnabled: false, permissions: [] });
        context.setDefaultTimeout(1500);
        context.setDefaultNavigationTimeout(2500);
        const page = await context.newPage();
        const endpoint = target ?? origin + path;
        let blocked = false;
        await context.routeWebSocket('**/*', async (ws) => { blocked = true; await ws.close(); });
        await context.route('**/*', async (route) => {
            const req = route.request();
            if (req.url() !== endpoint || !['GET', 'POST'].includes(req.method()) || !req.isNavigationRequest() || req.frame() !== page.mainFrame()) {
                blocked = true;
                await route.abort();
                return;
            }
            if (target) {
                try {
                    const body = await syntheticHtml(target, req.method(), req.postData());
                    await route.fulfill({ status: 200, body, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'", 'cache-control': 'no-store' } });
                }
                catch {
                    blocked = true;
                    await route.abort();
                }
                return;
            }
            await route.continue();
        });
        context.on('page', other => { blocked = true; void other.close().catch(() => { }); });
        page.on('download', d => { blocked = true; void d.cancel().catch(() => { }); });
        const initial = await page.goto(endpoint, { waitUntil: 'domcontentloaded' });
        if (initial?.status() !== 200)
            throw new Error('fixture');
        let completed = 0;
        for (const s of plan.steps) {
            if (blocked || page.url() !== endpoint || page.frames().length !== 1)
                throw new Error('isolation');
            if (s.op === 'fill')
                await page.getByRole('textbox', { name: plan.names?.textbox ?? 'Nickname', exact: true }).fill('A'.repeat(s.length));
            else if (s.op === 'click') {
                const [response] = await Promise.all([page.waitForNavigation({ waitUntil: 'domcontentloaded' }), page.getByRole('button', { name: plan.names?.button ?? 'Save', exact: true }).click()]);
                if (response?.status() !== 200)
                    throw new Error('fixture');
            }
            else if (s.op === 'expect-value') {
                if (await page.getByRole('textbox', { name: plan.names?.textbox ?? 'Nickname', exact: true }).inputValue() !== 'A'.repeat(s.length))
                    return { outcome: 'failed', completed, failedStep: completed + 1 };
            }
            else if (s.op === 'expect-text' && (await page.getByRole('status').textContent()) !== s.text)
                return { outcome: 'failed', completed, failedStep: completed + 1 };
            completed++;
        }
        if (blocked || page.url() !== endpoint || page.frames().length !== 1)
            throw new Error('isolation');
        return { outcome: 'passed', completed };
    }
    finally {
        try {
            await browser?.close();
        }
        finally {
            server.closeAllConnections();
            if (server.listening)
                await new Promise(ok => server.close(() => ok()));
        }
    }
}
