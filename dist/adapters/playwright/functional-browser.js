import { createHash, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { createFunctionalBridge } from '../../core/functional-browser-bridge/index.js';
import { buildBlackboxGraph } from '../../core/project-blackbox-graph/index.js';
import { readFunctionalStructure, createSyntheticSemanticScope } from './functional-structure.js';
// 这不是联机代理。受信工程宿主在进程内提供合成资源；不会把资源表或源码传给决策者。
const hash = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex');
const sid = (type, v) => type + '-' + hash(v).slice(0, 24);
const reject = () => { throw Error('functional-browser-invalid-fixture'); };
const limit = (n, min, max) => Number.isSafeInteger(n) && n >= min && n <= max;
const clean = (s) => typeof s === 'string' && s.length <= 128 && /^\/(?:[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)?(?:\/[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)?)*)?$/u.test(s);
/** 只能由独立受信的工程装配调用。签名、合成资源来源不能取自宿主模型或页面。 */
export async function exploreMemoryBrowser(fixture, budget, permit, decide, shutdown) {
    const f = structuredClone(fixture), b = structuredClone(budget);
    if (!f || !b || (Object.keys(f).filter(k => k !== 'nativeDisclosure').sort().join() !== 'entryUrl,labels,resources,targetId' || ('nativeDisclosure' in f && f.nativeDisclosure !== true)) || Object.keys(b).sort().join() !== 'height,maxActions,maxRequests,timeoutMs,width' ||
        !/^[a-z][a-z0-9-]{0,40}$/u.test(f.targetId) || !Array.isArray(f.resources) || !limit(f.resources.length, 1, 48) ||
        !Array.isArray(f.labels) || f.labels.length > 64 || f.labels.some((s) => typeof s !== 'string' || s.length > 64) ||
        !limit(b.maxRequests, 1, 64) || !limit(b.maxActions, 1, 24) || !limit(b.timeoutMs, 500, 30000) || !limit(b.width, 320, 1920) || !limit(b.height, 320, 1440))
        return reject();
    const assets = new Map();
    let size = 0;
    for (const r of f.resources) {
        if (!r || !['document', 'script'].includes(r.kind) || !clean(r.path) || assets.has(r.path) || typeof r.body !== 'string' || (size += Buffer.byteLength(r.body)) > 512 * 1024)
            return reject();
        assets.set(r.path, r);
    }
    const entry = new URL(f.entryUrl), origin = entry.origin;
    if (entry.protocol !== 'https:' || entry.port || !/^[a-z][a-z0-9-]{0,40}\.test$/u.test(entry.hostname))
        return reject();
    if (f.entryUrl !== origin + entry.pathname || assets.get(entry.pathname)?.kind !== 'document')
        return reject();
    const deadline = Date.now() + b.timeoutMs, timeout = AbortSignal.timeout(b.timeoutMs), signal = shutdown ? AbortSignal.any([shutdown, timeout]) : timeout, sessionId = 's-' + randomUUID();
    // 仅纯文档夹具可以操作原生展开控件；含脚本的旧夹具保留原有只读行为。
    const disclosures = f.nativeDisclosure === true;
    if (disclosures && [...assets.values()].some(r => r.kind !== 'document'))
        return reject();
    const gate = createFunctionalBridge({ sessionId, targetId: f.targetId, expiresAtMs: deadline, maxActions: b.maxActions, maxObservations: b.maxActions + 1, ...(disclosures ? { nativeDisclosure: true } : {}) });
    const frames = [], actions = [], graphActions = [], seen = new Set();
    const audit = [];
    let requests = 0, stop = 'complete', pending = null, denial = null;
    const result = () => {
        const observations = frames.map(v => ({ routeId: v.frame.routeId, roleId: 'synthetic-guest', viewportId: 'css-' + b.width + 'x' + b.height,
            regions: [...new Set(v.structure.controls.map(c => c.region))], facets: [sid('structure', v.frame.stateId),
                ...['expanded', 'selected'].filter(k => v.structure.controls.some(c => k === 'expanded' ? c.expanded === true : c.selected === true)),
                ...(v.structure.controls.some(c => c.field?.invalid) ? ['form-invalid'] : [])], controls: v.structure.controls.map(c => c.id) }));
        const graph = observations.length ? buildBlackboxGraph({ version: 1, targetId: f.targetId, maxStates: b.maxActions + 1, maxSteps: b.maxActions,
            observations, actions: graphActions.slice(0, observations.length - 1) }) : null;
        return { stop, denial, frames, actions, audit, requests, unverifiedAction: pending, graph, mode: 'trusted-memory-only', formal: false };
    };
    const bounded = async (fn) => {
        signal.throwIfAborted();
        let abort = () => { };
        try {
            return await Promise.race([Promise.resolve().then(fn), new Promise((_, no) => { abort = () => no(Error('deadline')); signal.addEventListener('abort', abort, { once: true }); })]);
        }
        finally {
            signal.removeEventListener('abort', abort);
        }
    };
    try {
        if (await bounded(() => permit('enter', f.targetId)) !== true) {
            stop = 'authorization';
            return result();
        }
    }
    catch {
        stop = signal.aborted ? 'deadline' : 'authorization';
        return result();
    }
    const browser = await chromium.launch({ channel: 'chrome', timeout: Math.max(1, deadline - Date.now()), args: ['--disable-background-networking', '--disable-sync', '--disable-component-update'] });
    const cancel = () => { void browser.close().catch(() => { }); };
    signal.addEventListener('abort', cancel, { once: true });
    try {
        signal.throwIfAborted();
        const ctx = await browser.newContext({ javaScriptEnabled: !disclosures, offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: { width: b.width, height: b.height } });
        const page = await ctx.newPage();
        let violation = false, docTicket = null, at = entry.pathname;
        const forbidden = () => { violation = true; };
        ctx.on('page', other => { forbidden(); void other.close().catch(() => { }); });
        page.on('download', d => { forbidden(); void d.cancel().catch(() => { }); });
        await ctx.routeWebSocket('**/*', s => { forbidden(); return s.close(); });
        await ctx.route('**/*', r => {
            requests++;
            const q = r.request(), u = new URL(q.url()), a = assets.get(u.pathname);
            if (violation || requests > b.maxRequests || signal.aborted || q.method() !== 'GET' || q.url() !== origin + u.pathname || q.frame() !== page.mainFrame() || !a ||
                q.resourceType() !== a.kind || (a.kind === 'document' && docTicket !== a.path)) {
                forbidden();
                return r.abort();
            }
            if (a.kind === 'document')
                docTicket = null;
            return r.fulfill({ status: 200, contentType: a.kind === 'document' ? 'text/html; charset=utf-8' : 'application/javascript',
                headers: { 'content-security-policy': "default-src 'none'; script-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'" },
                body: a.body });
        });
        const navigate = async (path) => { docTicket = path; at = path; await page.goto(origin + path, { waitUntil: 'load', timeout: Math.max(1, deadline - Date.now()) }); };
        const snapshot = async () => {
            const s = await readFunctionalStructure(page, { ...(disclosures ? { ...createSyntheticSemanticScope(origin, assets.get(at).body), includeNativeBindings: true } : { origin }), allowedLabels: f.labels });
            if (violation || page.url() !== origin + at || docTicket !== null)
                throw Error('memory-policy');
            return s;
        };
        // 每次观察独立持有节点和父节点；既不点击，也不发送页面事件或执行模型代码。
        let handles = [];
        const release = async () => { await Promise.all(handles.map(h => h.dispose())); handles = []; };
        const verified = async (el, owner, expected, update) => el.evaluate((node, args) => {
            const n = node, p = args.owner;
            if (!n.isConnected || !p.isConnected || n.namespaceURI !== 'http://www.w3.org/1999/xhtml' || n.tagName !== 'SUMMARY' ||
                n.parentElement !== p || p.tagName !== 'DETAILS' || p.querySelector(':scope > summary') !== n || p.hasAttribute('name') ||
                n.hasAttribute('role') || n.hasAttribute('aria-expanded') || n.closest('[hidden],[inert],[aria-hidden="true"],[aria-disabled="true"]') ||
                p.open !== args.expected)
                return false;
            if (args.update)
                p.open = !args.expected;
            return p.open === (args.update ? !args.expected : args.expected);
        }, { owner, expected, update });
        await navigate(at);
        for (;;) {
            signal.throwIfAborted();
            await release();
            const s = await snapshot();
            if (s.authBlocked || s.truncated || s.controls.length > 32) {
                stop = s.authBlocked ? 'authentication' : 'incomplete';
                break;
            }
            const stateId = 'sha256:' + hash([at, s]), routeId = sid('route', at), dest = new Map();
            const pins = new Map();
            if (disclosures) {
                // 观察用 document.querySelectorAll，只枚举文档树，不穿透开放的 Shadow DOM。
                handles = await page.$$('css:light=summary');
                const summaries = handles.slice();
                for (const c of s.controls) {
                    const ordinal = c.nativeSummaryOrdinal;
                    if (ordinal === undefined || c.role !== 'summary' || c.expanded === null || c.disabled)
                        continue;
                    const el = summaries[ordinal];
                    if (!el)
                        continue;
                    const parent = await el.evaluateHandle(node => node.parentElement);
                    const owner = parent.asElement();
                    if (!owner) {
                        await parent.dispose();
                        continue;
                    }
                    handles.push(owner);
                    if (await verified(el, owner, c.expanded, false))
                        pins.set(c.id, { el, owner, open: c.expanded });
                }
            }
            const controls = s.controls.map(c => {
                const pin = pins.get(c.id);
                if (pin)
                    return { id: c.id, role: c.role, visible: true, enabled: true, disclosure: pin.open ? 'open' : 'closed' };
                const path = c.path;
                if (c.role === 'link' && path !== null && assets.get(path)?.kind === 'document') {
                    const resourceId = sid('resource', path);
                    dest.set(resourceId, path);
                    return { id: c.id, role: c.role, visible: true, enabled: !c.disabled, resourceId };
                }
                return { id: c.id, role: c.role, visible: true, enabled: !c.disabled };
            });
            const frame = gate.openObservation({ routeId, stateId, controls }, Date.now()), view = { frame, structure: { ...s, controls: s.controls.map(({ nativeSummaryOrdinal: _, ...c }) => ({ ...c, path: null })) } };
            frames.push(view);
            pending = null;
            if (actions.length >= b.maxActions) {
                stop = 'budget';
                break;
            }
            const choice = await bounded(() => decide(structuredClone(view)));
            if (choice === null)
                break;
            const decision = gate.decide(choice, Date.now());
            audit.push({ observationId: decision.audit.observationId, stateId: decision.audit.stateId, targetId: f.targetId,
                controlId: decision.ok ? decision.controlId : null, action: decision.ok ? decision.action : null, reason: decision.reason });
            if (!decision.ok) {
                stop = 'denied';
                denial = decision.reason;
                break;
            }
            const op = decision.action;
            if (await bounded(() => permit(op, f.targetId)) !== true) {
                stop = 'authorization';
                break;
            }
            if (hash([at, await snapshot()]) !== stateId.slice(7)) {
                stop = 'drift';
                break;
            }
            const edge = hash([stateId, choice && typeof choice === 'object' && 'controlId' in choice ? choice.controlId : null, op]);
            if (seen.has(edge)) {
                stop = 'loop';
                break;
            }
            seen.add(edge);
            signal.throwIfAborted();
            pending = op;
            if (op === 'navigate') {
                const path = dest.get(decision.resourceId ?? '');
                if (!path) {
                    stop = 'policy';
                    break;
                }
                // 不点击页面处理器；唯一允许的目标是本轮可见链接所指且由受信宿主预置的文档。
                await navigate(path);
            }
            else if (op === 'expand-disclosure' || op === 'collapse-disclosure') {
                const pin = pins.get(decision.controlId), open = op === 'collapse-disclosure';
                if (!pin || pin.open !== open || !await verified(pin.el, pin.owner, open, true)) {
                    stop = 'drift';
                    break;
                }
                const next = await snapshot();
                if (next.authBlocked || next.truncated || next.controls.length > 32 || !await verified(pin.el, pin.owner, !open, false) ||
                    !next.controls.some(c => c.nativeSummaryOrdinal === s.controls.find(old => old.id === decision.controlId)?.nativeSummaryOrdinal && c.role === 'summary' && c.expanded === !open)) {
                    stop = 'incomplete';
                    break;
                }
            }
            actions.push(op);
            graphActions.push(op + '-' + decision.controlId);
        }
        return result();
    }
    catch (e) {
        if (signal.aborted || Date.now() >= deadline) {
            stop = 'deadline';
            return result();
        }
        if (violationError(e)) {
            stop = 'policy';
            return result();
        }
        throw e;
    }
    finally {
        gate.close();
        signal.removeEventListener('abort', cancel);
        await browser.close();
    }
}
function violationError(e) { return e instanceof Error && (/memory-policy|net::ERR_FAILED|net::ERR_ABORTED/u.test(e.message)); }
