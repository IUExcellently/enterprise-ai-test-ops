import { parseAssetBytes } from '../assets/index.js';
import { createHash } from 'node:crypto';
/** 只接受无资源、无脚本的 UTF-8 组件清单；不解析或托管用户 HTML。 */
export function compileStaticUiContent(bytes) {
    const fail = () => { throw Error('静态参考内容不符合受限格式'); };
    const plain = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
    const exact = (v, ks) => Object.keys(v).length === ks.length && ks.every(k => Object.hasOwn(v, k));
    if (bytes.length > 32768)
        fail();
    const parsed = parseAssetBytes(bytes, 'static-ui-content.json', 'json');
    if (!parsed.ok)
        return fail();
    const value = parsed.value;
    if (!plain(value) || !exact(value, ['format', 'components']) || value.format !== 'static-ui-content/v1' || !Array.isArray(value.components))
        return fail();
    if (value.components.length < 1 || value.components.length > 64)
        return fail();
    const roles = ['heading', 'button', 'paragraph', 'navigation'];
    const tags = { heading: 'h2', button: 'button', paragraph: 'p', navigation: 'nav' };
    const ids = new Set();
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const content = value.components.map((c) => {
        if (!plain(c) || !exact(c, ['id', 'role', 'text']) || typeof c.id !== 'string' || !/^[a-z][a-z0-9-]{0,47}$/.test(c.id) || ids.has(c.id) || !roles.some(r => r === c.role) || typeof c.text !== 'string' || !c.text.trim() || c.text.length > 256)
            return fail();
        ids.add(c.id);
        const tag = tags[c.role];
        return '<' + tag + ' data-component="' + c.id + '"' + (tag === 'button' ? ' type="button" disabled' : '') + '>' + esc(c.text) + '</' + tag + '>';
    }).join('');
    const originalDigest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
    const document = Buffer.from('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';base-uri \'none\';form-action \'none\'"></head><body><main>' + content + '</main></body></html>');
    return { originalDigest, document, documentDigest: 'sha256:' + createHash('sha256').update(document).digest('hex'), componentIds: [...ids], status: 'draft' };
}
