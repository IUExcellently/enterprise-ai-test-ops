import { createHash } from 'node:crypto';
const keys = ['version', 'entry', 'assetOrigins', 'apiOrigins', 'maxRequests', 'maxResponseBytes'];
function invalid() { throw new Error('目标预览输入无效，不允许联网'); }
function address(raw, originOnly = false) {
    if (typeof raw !== 'string' || raw.length > 2048)
        return invalid();
    // 仅接受明确的 ASCII 主机和简单路径，不允许 URL 解析器静默折叠或改写目标。
    const m = /^(https?):\/\/(\[::1\]|[a-zA-Z0-9.-]+)(?::([1-9]\d{0,4}))?(\/[a-zA-Z0-9/._~-]*)?$/.exec(raw);
    if (!m || m[0] !== raw)
        return invalid();
    const host = m[2].toLowerCase(), path = m[4] ?? '/';
    if (host !== '[::1]' && (host.length > 253 || host.split('.').some(x => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(x))))
        return invalid();
    if ((originOnly && path !== '/') || path.includes('//') || path.split('/').some(x => x === '.' || x === '..'))
        return invalid();
    if (m[1] === 'http' && !['localhost', '127.0.0.1', '[::1]'].includes(host))
        return invalid();
    let url;
    try {
        url = new URL(raw);
    }
    catch {
        return invalid();
    }
    if (url.hostname !== host || url.pathname !== path)
        return invalid();
    return url;
}
function origins(raw, app) {
    if (!Array.isArray(raw) || raw.length > 16)
        return invalid();
    const values = Array.from(raw, x => address(x, true).origin);
    if (values.includes(app) || new Set(values).size !== values.length)
        return invalid();
    return values.sort();
}
function limit(raw, max) {
    if (typeof raw !== 'number' || !Number.isSafeInteger(raw) || raw < 1 || raw > max)
        return invalid();
    return raw;
}
/** 离线绑定待审范围；不解析 DNS，不授予任何传输、身份或正式运行权限。 */
export function prepareTargetPreview(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        return invalid();
    const data = input;
    if (Object.keys(data).length !== keys.length || keys.some(x => !Object.hasOwn(data, x)) || data.version !== 1)
        return invalid();
    const url = address(data.entry);
    const scope = { version: 1, entry: url.href, origin: url.origin,
        assetOrigins: origins(data.assetOrigins, url.origin), apiOrigins: origins(data.apiOrigins, url.origin),
        maxRequests: limit(data.maxRequests, 256), maxResponseBytes: limit(data.maxResponseBytes, 8 * 1024 * 1024) };
    return { ...scope, scopeDigest: createHash('sha256').update(JSON.stringify(scope)).digest('hex'),
        status: 'blocked-no-transport', networkRequests: 0, executionAuthorized: false };
}
