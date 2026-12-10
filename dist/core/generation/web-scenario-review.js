import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
import { syntheticTarget } from './target.js';
export const WEB_SCENARIO_MAX_BYTES = 24 * 1024;
const sha = (v) => 'sha256:' + createHash('sha256').update(v).digest('hex');
const deny = () => { throw new Error('invalid-web-scenario-review'); };
function fields(o, k) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).length !== k.length || !k.every(x => Object.hasOwn(o, x)))
        return deny();
    return o;
}
function list(o, min, max) {
    return Array.isArray(o) && o.length >= min && o.length <= max ? o : deny();
}
function path(o) {
    return typeof o === 'string' && o.length <= 100 && /^\/[a-z0-9_-]+(?:\/[a-z0-9_-]+){0,5}(?:\?[a-z][a-z0-9_-]{0,20}=[a-z0-9_-]{1,32})?$/u.test(o) ? o : deny();
}
function label(o, max = 64) {
    return typeof o === 'string' && o.length > 0 && o.length <= max && o === o.trim() &&
        /^[\p{L}\p{N}\p{M} _.,，。！？：:()（）+-]+$/u.test(o) ? o : deny();
}
function decode(bytes) {
    if (bytes.byteLength > WEB_SCENARIO_MAX_BYTES)
        return deny();
    const p = parseAssetBytes(bytes, 'web-scenario.json', 'json');
    return p.ok ? p.value : deny();
}
function literal(o, allowed) {
    return typeof o === 'string' && allowed.includes(o) ? o : deny();
}
/** 离线预审；范围由独立材料提出，核对成功不代表操作者已经授权。 */
export function makeWebScenarioReview(planBytes, scopeBytes, rawTarget, viewportArgs, evidence) {
    const target = syntheticTarget(rawTarget);
    const url = new URL(target);
    const scope = fields(decode(scopeBytes), ['scopeVersion', 'routes']);
    if (scope['scopeVersion'] !== 1 || !['summary', 'failure-screenshot'].includes(evidence))
        return deny();
    const routes = list(scope['routes'], 1, 16).map(v => {
        const o = fields(v, ['method', 'path', 'redirect']);
        const method = literal(o['method'], ['GET', 'POST']), route = path(o['path']);
        const redirect = o['redirect'] === null ? null : path(o['redirect']);
        if (method === 'POST' && route.includes('?'))
            return deny();
        return { method, path: route, redirect };
    });
    const destinations = new Set(routes.filter(r => r.method === 'GET' && r.redirect === null).map(r => r.path));
    if (!destinations.has(url.pathname) || new Set(routes.map(r => r.method + ' ' + r.path)).size !== routes.length ||
        routes.some(r => r.redirect !== null && (!destinations.has(r.redirect) || (r.method === 'GET' && r.redirect === r.path))))
        return deny();
    const allow = (m, r) => routes.find(v => v.method === m && v.path === r) ?? deny();
    const p = fields(decode(planBytes), ['scenarioVersion', 'steps']);
    if (p['scenarioVersion'] !== 1)
        return deny();
    let current;
    let checks = 0;
    const ops = list(p['steps'], 2, 24).map((v, i) => {
        if (!v || typeof v !== 'object' || Array.isArray(v))
            return deny();
        const op = v['op'];
        const base = { step: i + 1 };
        if (op === 'navigate') {
            const o = fields(v, ['op', 'path']), r = path(o['path']), rule = allow('GET', r);
            current = rule.redirect ?? r;
            return { ...base, op: 'navigate', request: rule };
        }
        if (!current)
            return deny();
        if (op === 'fill' || op === 'select' || op === 'expect-value' || op === 'expect-text') {
            const o = fields(v, ['op', 'role', 'name', 'value']);
            const roles = op === 'fill' || op === 'expect-value' ? ['textbox'] : op === 'select' ? ['combobox'] : ['status', 'heading', 'cell', 'listitem', 'article', 'alert'];
            const role = literal(o['role'], roles), name = label(o['name']), value = label(o['value'], 96);
            if (op.startsWith('expect-'))
                checks++;
            const operation = op;
            return { ...base, op: operation, role, name, value, page: current };
        }
        if (op === 'submit') {
            const o = fields(v, ['op', 'name', 'method', 'path']), name = label(o['name']), route = path(o['path']);
            const rule = allow(literal(o['method'], ['GET', 'POST']), route), page = current;
            current = rule.redirect ?? route;
            return { ...base, op: 'submit', role: 'button', name, page, request: rule };
        }
        if (op === 'expect-no-horizontal-overflow') {
            const o = fields(v, ['op', 'toleranceCssPx']), toleranceCssPx = o['toleranceCssPx'];
            if (typeof toleranceCssPx !== 'number' || !Number.isInteger(toleranceCssPx) || toleranceCssPx < 0 || toleranceCssPx > 2)
                return deny();
            checks++;
            return { ...base, op: 'expect-no-horizontal-overflow', page: current, toleranceCssPx };
        }
        return deny();
    });
    const viewports = list(viewportArgs, 1, 4).map(v => {
        if (typeof v !== 'string')
            return deny();
        const m = /^([1-9]\d{2,3})x([1-9]\d{2,3})$/u.exec(v);
        const width = Number(m?.[1]), height = Number(m?.[2]);
        if (!m || width < 240 || width > 1920 || height < 240 || height > 1440)
            return deny();
        return { width, height };
    });
    if (checks === 0 || new Set(viewportArgs).size !== viewports.length)
        return deny();
    const material = { scenarioReviewVersion: 1, target, viewports, routes, operations: ops, evidence,
        navigationSideEffects: 'unknown', planDigest: sha(planBytes), scopeDigest: sha(scopeBytes) };
    return { ...material, reviewDigest: sha(Buffer.from('ai-testops:web-scenario-review:v1\0' + canonicalJson(material))),
        outcome: 'review-only', executed: false, browserStarted: false, evidenceCollected: false, authorization: 'not-granted', executionAuthorized: false };
}
