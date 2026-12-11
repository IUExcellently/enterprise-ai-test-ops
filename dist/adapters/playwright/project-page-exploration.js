import { request } from 'node:http';
import { controlRoles } from '../../core/project-page-exploration/index.js';
const reject = () => { throw Error('synthetic-page-observation-unavailable'); };
const htmlLimit = 96 * 1024;
async function readHtml(address, signal, owns) {
    if (signal.aborted || !owns())
        return reject();
    return new Promise((resolve, fail) => {
        const req = request({ host: '127.0.0.1', port: address.port, path: address.pathname, method: 'GET', agent: false,
            maxHeaderSize: 8192, signal, headers: { accept: 'text/html', 'accept-encoding': 'identity' } }, response => {
            // 仅接受专用夹具返回的静态 HTML。不保存响应头、正文、日志或凭证。
            if (response.statusCode !== 200 || response.headers['set-cookie'] || response.headers.location ||
                response.headers['content-encoding'] || !/^text\/html(?:;\s*charset=utf-8)?$/iu.test(response.headers['content-type'] ?? '')) {
                response.destroy();
                fail(Error('synthetic-response-rejected'));
                return;
            }
            const buffers = [];
            let size = 0;
            response.on('data', (chunk) => {
                size += chunk.length;
                if (size > htmlLimit || !owns()) {
                    response.destroy(Error('synthetic-response-rejected'));
                    return;
                }
                buffers.push(chunk);
            });
            response.on('error', fail);
            response.on('aborted', () => fail(Error('synthetic-response-interrupted')));
            response.on('end', () => { if (!signal.aborted && owns())
                resolve(Buffer.concat(buffers));
            else
                fail(Error('synthetic-response-interrupted')); });
        });
        req.on('error', fail);
        req.end();
    });
}
/** 独立浏览器中的本地合成黑盒观察：只接收地址，不读取业务项目源码或脚本，不接管用户 Chrome。 */
export function syntheticPageObserver(browser, origin, ownsListener, viewport = { width: 1280, height: 900 }) {
    const u = new URL(origin);
    if (origin !== u.origin || u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || !u.port || Number(u.port) < 1024 ||
        ![viewport.width, viewport.height].every(n => Number.isSafeInteger(n) && n >= 240 && n <= 4096))
        return reject();
    return async (raw, { signal, paths, testIds }) => {
        const url = new URL(raw);
        if (url.href !== raw || url.origin !== origin || url.username || url.password || url.search || url.hash ||
            !paths.includes(url.pathname) || !/^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?)?$/u.test(url.pathname) || signal.aborted)
            return reject();
        const html = await readHtml(url, signal, ownsListener);
        const context = await browser.newContext({ javaScriptEnabled: false, serviceWorkers: 'block', acceptDownloads: false, viewport });
        const abort = () => { void context.close().catch(() => { }); };
        signal.addEventListener('abort', abort, { once: true });
        try {
            if (signal.aborted || !ownsListener())
                return reject();
            const page = await context.newPage();
            let delivered = false, unplannedNavigation = false;
            await context.routeWebSocket('**/*', socket => socket.close());
            await context.route('**/*', route => {
                const req = route.request();
                if (!delivered && req.url() === raw && req.method() === 'GET' && req.isNavigationRequest() && req.frame() === page.mainFrame()) {
                    delivered = true;
                    return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html,
                        headers: { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" } });
                }
                if (req.isNavigationRequest())
                    unplannedNavigation = true;
                return route.abort();
            });
            await page.goto(raw, { waitUntil: 'domcontentloaded', timeout: 4000 });
            const obs = await page.evaluate(({ paths, ids, roles, origin, base }) => {
                const w = globalThis;
                const d = w.document;
                const visible = (e) => {
                    const r = e.getBoundingClientRect(), css = w.getComputedStyle(e);
                    const l = Math.max(0, r.left), t = Math.max(0, r.top), right = Math.min(w.innerWidth, r.right), b = Math.min(w.innerHeight, r.bottom);
                    return !e.hidden && e.getAttribute('aria-hidden') !== 'true' && css.display !== 'none' && css.visibility === 'visible' && Number(css.opacity) > 0 &&
                        right > l && b > t && e.contains(d.elementFromPoint((l + right) / 2, (t + b) / 2));
                };
                // 数量超限时返回不可判定，而非静默截断后宣称穷尽。
                const candidates = d.querySelectorAll('a[href],input,[data-testid]');
                if (candidates.length > 512)
                    throw Error();
                const els = Array.from(candidates).filter(visible);
                const login = els.some(e => e.tagName === 'INPUT' &&
                    (e.getAttribute('type')?.toLowerCase() === 'password' || e.getAttribute('autocomplete') === 'one-time-code'));
                const links = [], controls = [];
                if (!login) {
                    for (const el of els) {
                        if (el.tagName === 'A' && !el.hasAttribute('download') && !el.getAttribute('target')) {
                            const href = el.getAttribute('href');
                            // 此切片只认识精确绝对路径或同源绝对 URL。不解释页面脚本、片段、查询或相对导航。
                            if (href && href.length <= 512 && (href.startsWith('/') || href.startsWith(origin + '/'))) {
                                const next = new URL(href, base);
                                if (next.origin === origin && href === (href.startsWith('/') ? next.pathname : next.href) && !next.search && !next.hash && paths.includes(next.pathname) && !links.includes(next.pathname))
                                    links.push(next.pathname);
                            }
                        }
                        const id = el.getAttribute('data-testid');
                        if (!id || !ids.includes(id))
                            continue;
                        const tag = el.tagName, type = el.getAttribute('type')?.toLowerCase();
                        const native = tag === 'BUTTON' ? 'button' : tag === 'TEXTAREA' ? 'textbox' : tag === 'SELECT' ? 'combobox' : /^H[1-6]$/u.test(tag) ? 'heading' :
                            tag === 'INPUT' && (type === 'text' || type === 'search' || !type) ? 'textbox' : tag === 'INPUT' && type === 'checkbox' ? 'checkbox' : null;
                        const role = roles.find(r => r === (el.getAttribute('role') ?? native));
                        if (role)
                            controls.push({ testId: id, role });
                    }
                }
                return { links, controls, viewport: { width: w.innerWidth, height: w.innerHeight }, state: login ? 'login-required' : 'observed' };
            }, { paths: [...paths], ids: [...testIds], roles: [...controlRoles], origin, base: raw });
            if (!delivered || unplannedNavigation || signal.aborted || page.url() !== raw || !ownsListener())
                return reject();
            return { path: url.pathname, ...obs };
        }
        finally {
            signal.removeEventListener('abort', abort);
            await context.close();
        }
    };
}
