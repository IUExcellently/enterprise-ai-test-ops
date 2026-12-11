import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
const fail = () => { throw Error('invalid-exploration-scope'); };
const natural = (n, low, high) => Number.isSafeInteger(n) && n >= low && n <= high;
const safePath = (x) => typeof x === 'string' && x.length <= 160 && /^\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*\/?)?$/u.test(x);
const token = (x) => typeof x === 'string' && /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/u.test(x);
const canonical = (raw) => {
    if (typeof raw !== 'string' || raw.length > 512)
        return fail();
    const u = new URL(raw);
    if (u.href !== raw || !['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash || !safePath(u.pathname))
        return fail();
    return u;
};
const hash = (x) => 'sha256:' + createHash('sha256').update('project-page-exploration-v1\0' + canonicalJson(x)).digest('hex');
export const controlRoles = ['button', 'textbox', 'combobox', 'tab', 'dialog', 'checkbox', 'heading'];
/** 输入 URL 只产生建议，不读取目标、不发现隐蔽路由，不授予权限。 */
export function preparePageExploration(entry) {
    const url = canonical(entry);
    return { mode: 'url-only', entry: url.href, origin: url.origin, authorization: 'not-granted', requests: 0,
        unknowns: ['项目结构、页面行为和业务预期尚未确认'] };
}
export function digestPageExploration(p) {
    const u = canonical(p.entry);
    if (Object.keys(p).sort().join() !== 'entry,maxDepth,maxPages,maxRequests,readOnlyPaths,testIds,timeoutMs,version' ||
        p.version !== 1 || !Array.isArray(p.readOnlyPaths) || p.readOnlyPaths.length > 40 || !p.readOnlyPaths.includes(u.pathname) ||
        p.readOnlyPaths.some((v) => !safePath(v)) || new Set(p.readOnlyPaths).size !== p.readOnlyPaths.length ||
        !Array.isArray(p.testIds) || p.testIds.length > 64 || p.testIds.some((v) => !token(v)) || new Set(p.testIds).size !== p.testIds.length ||
        !natural(p.maxDepth, 0, 4) || !natural(p.maxPages, 1, 32) || !natural(p.maxRequests, 1, 32) || !natural(p.timeoutMs, 1, 90000))
        return fail();
    return hash(p);
}
function withDeadline(signal, work) {
    return new Promise((resolve, reject) => {
        const abort = () => reject(Error('exploration-deadline'));
        if (signal.aborted) {
            abort();
            return;
        }
        signal.addEventListener('abort', abort, { once: true });
        Promise.resolve().then(work).then(resolve, reject).finally(() => signal.removeEventListener('abort', abort)).catch(() => { });
    });
}
export async function collectPageGraph(plan, approvedScope, observer) {
    const p = structuredClone(plan), digest = digestPageExploration(p), u = canonical(p.entry);
    const allowed = new Set(p.readOnlyPaths), testIds = new Set(p.testIds);
    const queue = [{ path: u.pathname, depth: 0 }], seen = new Set([u.pathname]), pages = [], edges = [];
    const unknowns = new Set(['仅包括已批准且实际可见的页面，不代表系统全部功能', '当前页面表现不是经审核的业务预期']);
    const deadline = Date.now() + p.timeoutMs, signal = AbortSignal.timeout(p.timeoutMs);
    let requests = 0;
    while (queue.length && pages.length < p.maxPages && requests < p.maxRequests && Date.now() < deadline) {
        const task = queue.shift();
        // 机构侧独立校验时效、范围与停止条件；这里不把普通 JSON 当成授权。
        let granted;
        try {
            granted = await withDeadline(signal, () => approvedScope(digest, task.path));
        }
        catch {
            unknowns.add(signal.aborted ? '时间预算已耗尽' : '缺少有效页面观察授权');
            break;
        }
        if (granted !== true) {
            unknowns.add('缺少有效页面观察授权');
            break;
        }
        if (signal.aborted || Date.now() >= deadline) {
            unknowns.add('时间预算已耗尽');
            break;
        }
        let f;
        requests++;
        try {
            f = await withDeadline(signal, () => observer(u.origin + task.path, { paths: [...allowed], testIds: [...testIds], signal }));
        }
        catch {
            unknowns.add('页面观察中断或不符合约束');
            break;
        }
        if (signal.aborted || Date.now() >= deadline) {
            unknowns.add('时间预算已耗尽');
            break;
        }
        if (!f || Object.keys(f).sort().join() !== 'controls,links,path,state,viewport' || f.path !== task.path ||
            !['observed', 'login-required'].includes(f.state) || !f.viewport || !natural(f.viewport.width, 1, 16384) || !natural(f.viewport.height, 1, 16384) ||
            !Array.isArray(f.links) || f.links.length > 40 || f.links.some((x) => !allowed.has(x)) ||
            !Array.isArray(f.controls) || f.controls.length > 64 || f.controls.some(c => !c || !testIds.has(c.testId) || !controlRoles.includes(c.role)) ||
            new Set(f.controls.map(c => c.testId)).size !== f.controls.length) {
            unknowns.add('观察回执无效');
            break;
        }
        const login = f.state === 'login-required';
        const kept = { path: task.path, state: f.state, links: login ? [] : [...new Set(f.links)],
            controls: login ? [] : f.controls.map(({ testId, role }) => ({ testId, role })), viewport: { width: f.viewport.width, height: f.viewport.height } };
        pages.push(kept);
        if (login) {
            unknowns.add('出现登录或身份确认页，未填写凭证或继续交互');
            break;
        }
        for (const target of kept.links) {
            edges.push({ from: task.path, to: target });
            if (!seen.has(target) && task.depth < p.maxDepth) {
                seen.add(target);
                queue.push({ path: target, depth: task.depth + 1 });
            }
        }
    }
    const unvisitedAllowed = p.readOnlyPaths.filter(v => !pages.some(x => x.path === v));
    if (unvisitedAllowed.length)
        unknowns.add('部分已批准路径未观测：不可见、超预算、需确认或不可达');
    return { version: 1, kind: 'blackbox-page-map', scopeDigest: digest, entry: u.href, pages, edges, unvisitedAllowed,
        unknowns: [...unknowns], requests, authorization: 'exploration-only', formal: false, coverageDenominator: 'observed-approved-subset' };
}
/** 离线检查仅说明结构自洽；不认证观察者、来源或批准身份。 */
export async function validatePageGraph(plan, value) {
    const digest = digestPageExploration(plan);
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return fail();
    const g = value;
    if (g.scopeDigest !== digest || !Array.isArray(g.pages) || g.pages.length > plan.maxPages ||
        !Array.isArray(g.unknowns) || g.unknowns.length > 8 || !natural(g.requests, g.pages.length, plan.maxRequests) ||
        g.requests > g.pages.length + 1)
        return fail();
    const fixed = ['仅包括已批准且实际可见的页面，不代表系统全部功能', '当前页面表现不是经审核的业务预期'];
    const optional = ['缺少有效页面观察授权', '时间预算已耗尽', '页面观察中断或不符合约束', '观察回执无效', '出现登录或身份确认页，未填写凭证或继续交互', '部分已批准路径未观测：不可见、超预算、需确认或不可达'];
    if (!g.unknowns.every((v) => [...fixed, ...optional].includes(v)) || new Set(g.unknowns).size !== g.unknowns.length)
        return fail();
    let i = 0;
    // 只回放已记录的观察；不打开目标或浏览器。
    const replay = await collectPageGraph(plan, () => Promise.resolve(i < g.pages.length), () => Promise.resolve(g.pages[i++]));
    for (const reason of fixed)
        if (!g.unknowns.includes(reason))
            return fail();
    for (const reason of optional.slice(-2))
        if (g.unknowns.includes(reason) !== replay.unknowns.includes(reason))
            return fail();
    if (canonicalJson({ ...replay, requests: g.requests, unknowns: g.unknowns }) !== canonicalJson(g))
        return fail();
    return structuredClone(g);
}
