import { buildBlackboxGraph } from '../../core/project-blackbox-graph/index.js';
import { chromium } from 'playwright-core';
// 工程替身的路由和资源由安装包所有；从不绑定真实端口，也不接受调用方提供页面或代码。
const origin = 'http://127.0.0.1:49152';
const html = '<!doctype html><html lang="zh"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>合成管理台</title></head><body><main></main><script src="/app.js"></script></body></html>';
const script = `
const root=document.querySelector('main');
let expanded=false, catalog=false, ready=false, detail=false, selected=false;
function render(){
  root.replaceChildren();
  function el(tag,attrs,label,parent=root){const e=document.createElement(tag);for(const [k,v] of Object.entries(attrs))e.setAttribute(k,v);if(label)e.textContent=label;parent.appendChild(e);return e;}
  function button(id,label,fn,attrs={}){const b=el('button',{'data-control':id,type:'button',...attrs},label);b.onclick=fn;}
  button('menu','业务菜单',()=>{expanded=!expanded;if(!expanded)catalog=false;render()},{'aria-expanded':String(expanded)});
  if(expanded)button('catalog','业务目录',()=>{catalog=!catalog;render()},{'aria-expanded':String(catalog)});
  if(expanded&&catalog)button('market','专家市场',()=>{location.hash='/market';ready=false;render();setTimeout(()=>{ready=true;render()},25)});
  if(location.hash!=='#/market')return;
  if(!ready){el('div',{role:'status'},'正在载入');return;}
  el('section',{'data-state':'market-ready','aria-label':'专家目录'},'专家列表');
  button('details','查看详情',()=>{detail=true;render()});
  el('input',{type:'search','data-control':'search',maxlength:'50','aria-label':'搜索专家'});
  el('input',{type:'text',value:'PRIVATE-FIXTURE-VALUE',hidden:''});
  if(detail){const d=el('section',{role:'dialog','aria-label':'专家详情'});const b=el('button',{type:'button','data-control':'select','aria-pressed':String(selected)},'选择专家',d);b.onclick=()=>{selected=true;detail=false;render()};}
  if(selected)el('output',{'data-state':'selected'},'已选择');
  button('send','发送',()=>{document.body.dataset.unexpected='sent'});
}
render();
`;
const commands = ['menu', 'catalog', 'market', 'details', 'select'];
const ids = [...commands, 'send', 'search'];
const valid = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
const refuse = () => { throw Error('dynamic-fixture-scope-rejected'); };
async function observe(page) {
    const route = page.url() === origin + '/' ? '/' : page.url() === origin + '/#/market' ? '/market' : refuse();
    // 仅等待固定可信夹具的异步业务就绪标记，不把空 DOM 当作完成。
    if (route === '/market')
        await page.locator('[data-state="market-ready"]').waitFor({ state: 'visible' });
    const controls = [];
    for (const id of ids) {
        const item = page.locator('[data-control="' + id + '"]');
        if (!await item.isVisible())
            continue;
        const booleanAttr = async (name) => { const v = await item.getAttribute(name); return v === null ? null : v === 'true' ? true : v === 'false' ? false : refuse(); };
        controls.push({ id, role: id === 'search' ? 'searchbox' : 'button', expanded: await booleanAttr('aria-expanded'), pressed: await booleanAttr('aria-pressed'),
            maxLength: id === 'search' && await item.getAttribute('maxlength') === '50' ? 50 : null });
    }
    const viewport = await page.evaluate(() => {
        const w = globalThis;
        return { width: w.innerWidth, height: w.innerHeight, dpr: w.devicePixelRatio, visualScale: w.visualViewport?.scale ?? null };
    });
    return { route, controls, dialog: await page.getByRole('dialog').isVisible(), selected: await page.locator('[data-state="selected"]').isVisible(), viewport };
}
/** 仅限受信装配的合成工程观察。独立授权函数与建议函数分离，无通用脚本入口，无正式执行权限。 */
export async function observeDynamicFixture(raw, decide, authorize) {
    const p = structuredClone(raw);
    if (!p || Object.keys(p).sort().join() !== 'allowed,fixture,height,maxActions,maxRequests,timeoutMs,width' || p.fixture !== 'market-memory-v1' ||
        !Array.isArray(p.allowed) || p.allowed.length > commands.length || new Set(p.allowed).size !== p.allowed.length || p.allowed.some((id) => !commands.includes(id)) ||
        !valid(p.maxActions, 0, 12) || !valid(p.maxRequests, 2, 8) || !valid(p.timeoutMs, 500, 30000) || !valid(p.width, 320, 1920) || !valid(p.height, 320, 1440))
        return refuse();
    const observations = [], steps = [];
    let requests = 0, stop = 'complete', version = null, ua = null;
    let unverifiedAction = null;
    // 截止或中断后缺少目标状态的动作，不伪造成已经观察到的边。
    const result = () => ({ graph: observations.length ? buildBlackboxGraph({ version: 1, targetId: 'market-memory-v1', maxStates: p.maxActions + 1, maxSteps: p.maxActions,
            observations: observations.map(o => ({ routeId: o.route === '/' ? 'home' : 'market', roleId: 'fixture-guest', viewportId: 'css-' + o.viewport.width + 'x' + o.viewport.height,
                regions: o.dialog ? ['main', 'dialog'] : ['main'], facets: [o.selected ? 'selected' : 'unselected', o.controls.some(c => c.expanded === true) ? 'expanded' : 'collapsed'],
                controls: o.controls.map(c => c.id) })), actions: steps.slice(0, observations.length - 1) }) : null, kind: 'synthetic-dynamic-observation', formal: false, observations, steps, unverifiedAction, requests, stop, version, ua });
    const signal = AbortSignal.timeout(p.timeoutMs), deadline = Date.now() + p.timeoutMs;
    async function bounded(fn) {
        signal.throwIfAborted();
        let abort = () => { };
        try {
            return await Promise.race([new Promise((_, reject) => { abort = () => reject(Error('deadline')); signal.addEventListener('abort', abort, { once: true }); }), Promise.resolve().then(fn)]);
        }
        finally {
            signal.removeEventListener('abort', abort);
        }
    }
    // 授权失败时不创建浏览器。函数只由可信程序提供，不从项目资产反序列化。
    try {
        if (await bounded(() => authorize('enter')) !== true) {
            stop = 'denied';
            return result();
        }
    }
    catch {
        stop = signal.aborted ? 'deadline' : 'denied';
        return result();
    }
    const browser = await chromium.launch({ channel: 'chrome', timeout: Math.max(1, deadline - Date.now()), args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'] });
    const cancel = () => { void browser.close().catch(() => { }); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
        signal.throwIfAborted();
        version = browser.version();
        const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: { width: p.width, height: p.height }, deviceScaleFactor: 1 });
        ctx.setDefaultTimeout(Math.min(p.timeoutMs, 3000));
        const page = await ctx.newPage();
        const delivered = new Set();
        let unexpected = false;
        ctx.on('page', other => { unexpected = true; void other.close().catch(() => { }); });
        page.on('download', download => { unexpected = true; void download.cancel().catch(() => { }); });
        await ctx.routeWebSocket('**/*', socket => { unexpected = true; return socket.close(); });
        await ctx.route('**/*', route => {
            const req = route.request(), url = req.url();
            requests++;
            if (requests > p.maxRequests || delivered.has(url) || req.method() !== 'GET' || req.frame() !== page.mainFrame() ||
                !(url === origin + '/' && req.resourceType() === 'document' || url === origin + '/app.js' && req.resourceType() === 'script')) {
                unexpected = true;
                return route.abort();
            }
            delivered.add(url);
            return route.fulfill({ status: 200, contentType: url.endsWith('.js') ? 'application/javascript' : 'text/html; charset=utf-8',
                headers: { 'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'" }, body: url.endsWith('.js') ? script : html });
        });
        await page.goto(origin + '/', { waitUntil: 'load' });
        ua = await page.evaluate(() => globalThis.navigator.userAgent);
        const edges = new Set();
        for (;;) {
            signal.throwIfAborted();
            if (unexpected || delivered.size !== 2 || !await page.locator('[data-control="menu"]').isVisible())
                return refuse();
            const before = await observe(page);
            observations.push(before);
            unverifiedAction = null;
            if (steps.length >= p.maxActions) {
                stop = 'budget';
                break;
            }
            const choice = await bounded(() => decide(structuredClone(before)));
            if (choice === null)
                break;
            const cmd = commands.find(id => id === choice);
            if (!cmd || !before.controls.some(c => c.id === cmd) || !p.allowed.includes(cmd)) {
                stop = 'denied';
                break;
            }
            const key = JSON.stringify([before, cmd]);
            if (edges.has(key)) {
                stop = 'loop';
                break;
            }
            if (await bounded(() => authorize(cmd)) !== true) {
                stop = 'denied';
                break;
            }
            signal.throwIfAborted();
            unverifiedAction = cmd;
            await page.locator('[data-control="' + cmd + '"]').click({ timeout: Math.max(1, Math.min(deadline - Date.now(), 2000)) });
            steps.push(cmd);
            edges.add(key);
        }
        return result();
    }
    catch (e) {
        if (signal.aborted) {
            stop = 'deadline';
            return result();
        }
        throw e;
    }
    finally {
        signal.removeEventListener('abort', cancel);
        await browser.close();
    }
}
