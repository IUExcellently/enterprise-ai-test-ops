// 只投影经原文摘要核验的节点数据；这是设计侧观测，不是 DOM/CSS 实测或审核。
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const number = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const bounded = (v, allowed) => typeof v === 'string' && allowed.includes(v);
const word = (v) => typeof v === 'string' && v.length <= 96 && /^[\p{L}\p{N}][\p{L}\p{N} ._:-]*$/u.test(v);
const lengths = ['paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'cornerRadius', 'strokeWeight'];
const known = new Set(['id', 'name', 'type', 'children', 'visible', 'componentId', 'layoutMode', 'fills', 'boundVariables', 'absoluteBoundingBox', 'style',
    ...lengths, 'itemSpacing', 'counterAxisSpacing', 'rectangleCornerRadii', 'constraints', 'opacity', 'strokes', 'effects', 'componentProperties', 'characters']);
export function projectFigmaDesignValues(node) {
    const facts = [], manual = new Set();
    const bound = obj(node.boundVariables) ? node.boundVariables : {};
    const fact = (field, value, interpretation) => {
        if (Object.hasOwn(bound, field) || Object.hasOwn(bound, field.split('.')[0]))
            manual.add(field + ':variable');
        else
            facts.push({ field, value, interpretation });
    };
    for (const k of [...lengths, 'itemSpacing', 'counterAxisSpacing']) {
        const n = node[k];
        if (n === undefined)
            continue;
        if (!number(n, k.endsWith('Spacing') ? -1e5 : 0, 1e5))
            manual.add(k + ':unsupported-value');
        else
            fact(k, n, 'design-unit');
    }
    if (node.opacity !== undefined) {
        if (number(node.opacity, 0, 1))
            fact('opacity', node.opacity, 'unit-interval');
        else
            manual.add('opacity:unsupported-value');
    }
    if (node.rectangleCornerRadii !== undefined) {
        if (Array.isArray(node.rectangleCornerRadii) && node.rectangleCornerRadii.length === 4 && node.rectangleCornerRadii.every(n => number(n, 0, 1e5)))
            fact('rectangleCornerRadii', node.rectangleCornerRadii.slice(), 'top-left-clockwise-design-units');
        else
            manual.add('rectangleCornerRadii:unsupported-value');
    }
    if (obj(node.constraints))
        for (const axis of ['horizontal', 'vertical']) {
            const value = node.constraints[axis];
            if (value === undefined)
                continue;
            if (bounded(value, axis === 'horizontal' ? ['LEFT', 'RIGHT', 'CENTER', 'LEFT_RIGHT', 'SCALE'] : ['TOP', 'BOTTOM', 'CENTER', 'TOP_BOTTOM', 'SCALE']))
                fact('constraints.' + axis, value, 'design-constraint-not-css');
            else
                manual.add('constraints.' + axis + ':unknown-enum');
        }
    if (obj(node.style)) {
        const spec = { fontSize: [0, 1e4], fontWeight: [1, 1000], lineHeightPx: [0, 1e5], letterSpacing: [-1e4, 1e4] };
        for (const [key, [min, max]] of Object.entries(spec)) {
            const value = node.style[key];
            if (value === undefined)
                continue;
            if (Object.hasOwn(bound, key) || obj(node.style.boundVariables) && Object.hasOwn(node.style.boundVariables, key))
                manual.add('style.' + key + ':variable');
            else if (number(value, min, max))
                fact('style.' + key, value, 'design-typography-not-rendered');
            else
                manual.add('style.' + key + ':unsupported-value');
        }
        if (node.style.fontFamily !== undefined) {
            if (!word(node.style.fontFamily) || Object.hasOwn(bound, 'fontFamily') || obj(node.style.boundVariables) && Object.hasOwn(node.style.boundVariables, 'fontFamily'))
                manual.add('style.fontFamily:unresolved');
            else
                fact('style.fontFamily', node.style.fontFamily, 'requested-font-not-loaded');
        }
        if (Object.keys(node.style).some(k => !Object.hasOwn(spec, k) && k !== 'fontFamily' && k !== 'boundVariables'))
            manual.add('style:additional-properties');
    }
    for (const paint of ['strokes', 'fills']) {
        const v = node[paint];
        if (v === undefined)
            continue;
        if (!Array.isArray(v) || v.length !== 1 || !obj(v[0]) || v[0].type !== 'SOLID' || v[0].visible === false || v[0].boundVariables ||
            v[0].blendMode !== undefined && v[0].blendMode !== 'NORMAL' || !obj(v[0].color)) {
            manual.add(paint + ':compound-or-unsupported');
            continue;
        }
        const color = v[0].color, channels = [color.r, color.g, color.b, v[0].opacity ?? 1];
        if (channels.every(n => number(n, 0, 1)) && (color.a === undefined || color.a === 1))
            fact(paint, channels, 'solid-rgba-design');
        else
            manual.add(paint + ':unsupported-channel');
    }
    const effects = node.effects;
    if (effects !== undefined) {
        if (!Array.isArray(effects) || effects.length > 16)
            manual.add('effects:unsupported');
        else if (effects.length) {
            const types = effects.map(e => obj(e) && bounded(e.type, ['DROP_SHADOW', 'INNER_SHADOW', 'LAYER_BLUR', 'BACKGROUND_BLUR']) ? String(e.type) : 'OTHER');
            fact('effects', types, 'inventory-only');
            manual.add('effects:render-review');
        }
    }
    if (node.componentProperties !== undefined)
        manual.add('componentProperties:instance-overrides');
    if (Object.keys(node).some(k => !known.has(k)))
        manual.add('node:additional-properties');
    return { facts, manual: [...manual].sort(), cssEquivalenceVerified: false };
}
