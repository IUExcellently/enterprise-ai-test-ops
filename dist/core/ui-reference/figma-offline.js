import { digestUiFidelityReference } from './fidelity.js';
import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/index.js';
const knownTypes = new Set(['FRAME', 'COMPONENT', 'COMPONENT_SET', 'INSTANCE', 'GROUP', 'TEXT', 'RECTANGLE']);
const layoutModes = new Set(['NONE', 'HORIZONTAL', 'VERTICAL', 'GRID']);
const geometry = ['x', 'y', 'width', 'height'];
const lengths = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'itemSpacing', 'counterAxisSpacing', 'cornerRadius', 'strokeWeight'];
const typography = ['fontSize', 'fontWeight', 'lineHeightPx', 'letterSpacing'];
const ids = /^\d{1,12}:\d{1,12}$/u;
const bad = () => { throw Error('figma-offline-reference-rejected'); };
function record(x) {
    if (!x || typeof x !== 'object' || Array.isArray(x))
        return bad();
    return x;
}
function numeric(obj, keys, allowNegative = new Set()) {
    const out = {};
    for (const k of keys) {
        const v = obj[k];
        if (v === undefined)
            continue;
        if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > 1000000 || (!allowNegative.has(k) && v < 0))
            return bad();
        out[k] = v;
    }
    return out;
}
/** 兼容 Figma 文件节点的有限本地结构，不取网络、解析 CSS/JS、读取截图路径或批准参考/映射。 */
export function prepareOfflineFigmaNodes(bytes, pin) {
    if (!bytes.byteLength || bytes.byteLength > 1024 * 1024 || !/^[A-Za-z0-9_-]{3,128}$/u.test(pin.fileKey) ||
        !ids.test(pin.nodeId) || !/^[A-Za-z0-9._-]{1,128}$/u.test(pin.revision) ||
        'sha256:' + createHash('sha256').update(bytes).digest('hex') !== pin.sourceDigest)
        return bad();
    const parsed = parseAssetBytes(Buffer.from(bytes), 'figma-nodes.json', 'json');
    if (!parsed.ok)
        return bad();
    const doc = record(parsed.value);
    if (doc.version !== pin.revision)
        return bad();
    const entry = record(record(doc.nodes)[pin.nodeId]);
    const seen = new Set(), nodes = [], omitted = [];
    function walk(raw, parentId, depth) {
        const o = record(raw), { id, type } = o;
        if (depth > 12 || seen.size >= 256 || typeof id !== 'string' || !ids.test(id) || seen.has(id) || typeof type !== 'string' || type.length > 48 ||
            (depth === 0 && id !== pin.nodeId))
            return bad();
        seen.add(id);
        if (!knownTypes.has(type) || o.visible === false) {
            omitted.push({ nodeId: id, reason: o.visible === false ? 'invisible' : 'unsupported-type' });
            return;
        }
        const bounds = o.absoluteBoundingBox == null ? null : numeric(record(o.absoluteBoundingBox), geometry, new Set(['x', 'y']));
        if (bounds && Object.keys(bounds).length !== 4)
            return bad();
        let layoutMode = null;
        if (o.layoutMode !== undefined) {
            if (typeof o.layoutMode !== 'string' || !layoutModes.has(o.layoutMode))
                return bad();
            layoutMode = o.layoutMode;
        }
        const boundFields = o.boundVariables === undefined ? [] : Object.keys(record(o.boundVariables)).sort();
        if (boundFields.length > 64 || boundFields.some(k => !/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(k)))
            return bad();
        nodes.push({ nodeId: id, parentId, type, layoutMode, bounds,
            dimensions: numeric(o, lengths, new Set(['itemSpacing', 'counterAxisSpacing'])),
            typography: o.style === undefined ? {} : numeric(record(o.style), typography, new Set(['letterSpacing'])),
            boundFields, needsManualReview: true });
        if (o.children !== undefined) {
            if (!Array.isArray(o.children) || o.children.length > 256)
                return bad();
            for (const child of o.children)
                walk(child, id, depth + 1);
        }
    }
    walk(entry.document, null, 0);
    return { version: 1, state: 'draft', source: { ...pin, kind: 'figma' }, nodes, omitted,
        networkRequests: 0, referenceApproved: false, mappingApproved: false,
        unresolved: ['bound-variables', 'design-to-browser-coordinate-space', 'rendered-fonts', 'image-export', 'compound-paint', 'component-properties'] };
}
/** 仅把已有离线节点中能解释的度量装入同一参考契约；坐标系、变量和 DOM 映射不作推断。 */
export function prepareOfflineFigmaReference(bytes, pin, context) {
    const draft = prepareOfflineFigmaNodes(bytes, pin);
    const targets = [];
    const excluded = [];
    for (const n of draft.nodes) {
        const rules = [];
        const add = (metric, v, field) => {
            if (v === undefined)
                return;
            if (n.boundFields.includes(field)) {
                excluded.push(n.nodeId + '/' + field);
                return;
            }
            rules.push({ metric, expected: v, tolerance: 0, severity: 'major' });
        };
        // 未知缩放、变换或裁切时绝不把画布绝对位置当作浏览器坐标。
        add('font-size', n.typography.fontSize, 'fontSize');
        add('line-height', n.typography.lineHeightPx, 'lineHeightPx');
        add('font-weight', n.typography.fontWeight, 'fontWeight');
        for (const [k, m] of [['paddingLeft', 'padding-left'], ['paddingRight', 'padding-right'], ['paddingTop', 'padding-top'], ['paddingBottom', 'padding-bottom']])
            add(m, n.dimensions[k], k);
        if (!rules.length) {
            excluded.push(n.nodeId + '/no-comparable-rule');
            continue;
        }
        targets.push({ component: n.nodeId, actualId: 'unmapped-' + n.nodeId, mapping: 'unmapped', rules });
    }
    if (!targets.length)
        return bad();
    const original = Buffer.from(bytes);
    const reference = { protocol: 'ui-fidelity-reference/v1', id: 'offline-figma-' + pin.nodeId, revision: pin.revision, kind: 'figma', sourceId: pin.fileKey + '/' + pin.nodeId, sourceDigest: pin.sourceDigest, context, targets };
    return { reference, original, referenceDigest: digestUiFidelityReference(reference, original), state: 'draft', omitted: draft.omitted, excluded, unresolved: draft.unresolved, networkRequests: 0 };
}
