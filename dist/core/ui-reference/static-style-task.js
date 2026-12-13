import { createHash } from 'node:crypto';
import { compileStaticUiContent } from './static-content.js';
/** 从清单已验的字节装配受限参考文档。只接受可完整重建的规则，外部链接和任意 CSS 不传给渲染器。 */
export function compileStaticStyleTask(entry, html, resources) {
    if (html.length > 32768)
        return null;
    const decode = (b) => new TextDecoder('utf-8', { fatal: true }).decode(b);
    let source;
    try {
        source = decode(html).trim();
    }
    catch {
        return null;
    }
    const link = /^<link rel="stylesheet" href="((?:[a-z][a-z0-9-]{0,31}\/){0,3}[a-z][a-z0-9-]{0,47}\.css)">\s*/u.exec(source);
    if (!link)
        return null;
    const target = entry.slice(0, entry.lastIndexOf('/') + 1) + link[1];
    const sheet = resources.get(target);
    if (!sheet || sheet.length > 8192)
        return null;
    let css;
    try {
        css = decode(sheet).trim();
    }
    catch {
        return null;
    }
    const componentPattern = /<(h2|p|button|nav)>([^<>&]{1,256})<\/\1>\s*/guy;
    const tagRoles = { h2: 'heading', p: 'paragraph', button: 'button', nav: 'navigation' };
    const components = [];
    let at = link[0].length;
    while (at < source.length) {
        componentPattern.lastIndex = at;
        const m = componentPattern.exec(source);
        if (!m || !m[2].trim() || components.length >= 64)
            return null;
        components.push({ role: tagRoles[m[1]], id: 'ref-' + (components.length + 1), text: m[2] });
        at = componentPattern.lastIndex;
    }
    if (!components.length)
        return null;
    const block = /(h2|p|button|nav)\s*\{([^{}]+)\}\s*/guy;
    const rule = /(padding-(?:left|right|top|bottom)|font-size|line-height|border-radius)\s*:\s*(0|[1-9][0-9]{0,2})px\s*;\s*/guy;
    const selectors = new Set();
    let normalized = '';
    at = 0;
    while (at < css.length) {
        block.lastIndex = at;
        const b = block.exec(css);
        if (!b || selectors.has(b[1]))
            return null;
        selectors.add(b[1]);
        const fields = new Set(), body = b[2].trim();
        let i = 0;
        normalized += b[1] + '{';
        while (i < body.length) {
            rule.lastIndex = i;
            const m = rule.exec(body);
            if (!m || fields.has(m[1]) || Number(m[2]) > 256)
                return null;
            fields.add(m[1]);
            normalized += m[1] + ':' + m[2] + 'px;';
            i = rule.lastIndex;
        }
        if (!fields.size)
            return null;
        normalized += '}';
        at = block.lastIndex;
    }
    if (!selectors.size)
        return null;
    const safe = compileStaticUiContent(Buffer.from(JSON.stringify({ format: 'static-ui-content/v1', components })));
    const hash = (v) => createHash('sha256').update(v).digest();
    const policy = "style-src 'sha256-" + hash(normalized).toString('base64') + "'";
    const output = Buffer.from(safe.document.toString('utf8').replace("default-src 'none';", "default-src 'none';" + policy + ";")
        .replace('</head>', '<style>' + normalized + '</style></head>'));
    return { ...safe, originalDigest: 'sha256:' + hash(html).toString('hex'), document: output, documentDigest: 'sha256:' + hash(output).toString('hex'),
        styleSource: target, styleSourceDigest: 'sha256:' + hash(sheet).toString('hex'), measured: false };
}
