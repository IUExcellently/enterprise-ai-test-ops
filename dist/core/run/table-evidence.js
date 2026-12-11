import { parseAssetBytes } from '../assets/index.js';
const roles = { 'table-observation': 'application/json', 'table-failure-selection': 'image/png' };
export const TABLE_OBSERVATION = 'Playwright 附件 table-observation（已按规则脱敏）';
export const TABLE_FAILURE = 'Playwright 附件 table-failure-selection';
export function tableAttachmentRole(a, status) {
    if (a.name === 'table-observation' && a.contentType === roles[a.name] && (status === 'passed' || status === 'failed'))
        return 'observation';
    if (a.name === 'table-failure-selection' && a.contentType === roles[a.name] && status === 'failed')
        return 'failure';
    return undefined;
}
const exact = (v, keys) => !!v && typeof v === 'object' && !Array.isArray(v) &&
    Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
export function isTableObservation(raw, cfg, passed) {
    if (!raw.length || raw.length > 4096)
        return false;
    const parsed = parseAssetBytes(raw, 'table-observation.json', 'json');
    if (!parsed.ok)
        return false;
    const o = parsed.value;
    if (!exact(o, ['version', 'configuration', 'dimensions', 'ua', 'browser', 'browserVersion', 'os', 'mode', 'apiReads', 'denied', 'selectionMatched']) ||
        o.version !== 1 || o.configuration !== cfg.id || o.denied !== 0 || o.selectionMatched !== passed ||
        typeof o.apiReads !== 'number' || !Number.isSafeInteger(o.apiReads) || o.apiReads < 1 || o.apiReads > 32 ||
        o.browser !== 'Google Chrome' || typeof o.browserVersion !== 'string' || !/^\d{1,4}(?:\.\d{1,8}){3}$/u.test(o.browserVersion) ||
        !['darwin', 'linux', 'win32'].includes(String(o.os)) || o.mode !== 'headless' ||
        typeof o.ua !== 'string' || o.ua.length > 320 || !/^Mozilla\/5\.0 [\x20-\x7e]+$/u.test(o.ua))
        return false;
    const d = o.dimensions;
    return exact(d, ['width', 'height', 'dpr', 'touch', 'scale']) && d.width === cfg.width && d.height === cfg.height &&
        d.dpr === 1 && d.touch === cfg.touch && d.scale === 1;
}
