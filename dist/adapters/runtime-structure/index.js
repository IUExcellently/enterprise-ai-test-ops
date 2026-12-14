// 这里只处理宿主最小化后的元数据；不接受 URL、定位器、源码、页面文案或控件值。
const tags = ['button', 'input', 'textarea', 'select', 'a', 'div', 'span', 'label', 'summary', 'option'];
const roles = ['button', 'textbox', 'searchbox', 'combobox', 'link', 'checkbox', 'radio', 'tab', 'switch', 'listbox', 'option', 'generic', 'unknown'];
const types = ['click', 'pointerenter', 'mouseenter', 'mouseover', 'pointerover', 'change', 'input', 'blur', 'focusout'];
const resources = ['Script', 'Stylesheet', 'Document', 'Image', 'Font', 'Fetch', 'XHR', 'Other'];
const fail = () => { throw Error('runtime-projection-invalid'); };
function record(v, keys) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.getPrototypeOf(v) !== Object.prototype ||
        Object.keys(v).length !== keys.length || !keys.every(k => Object.hasOwn(v, k)))
        return fail();
    return v;
}
function token(value, allowed) {
    return typeof value === 'string' && allowed.includes(value) ? value : fail();
}
function list(value, max) {
    if (!Array.isArray(value) || value.length > max || Object.keys(value).length !== value.length)
        return fail();
    return Array.from(value);
}
function integer(value, min, max) {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max ? value : fail();
}
function normalize(event) {
    if (['pointerenter', 'mouseenter', 'mouseover', 'pointerover'].includes(event))
        return 'hover';
    return event === 'focusout' ? 'blur' : event;
}
/** 被动能力提示不是可操作性证明，更不是业务结果或执行许可。node 只在当前投影内有效。 */
export function analyzeRuntimeStructure(input) {
    const p = record(input, ['version', 'controls', 'resources', 'sourceMapCount']);
    if (p.version !== 1 && p.version !== 2)
        return fail();
    const extended = p.version === 2;
    const seen = new Set();
    const controls = list(p.controls, 256).map(item => {
        const c = record(item, ['node', 'tag', 'role', 'visible', 'enabled', 'listeners', ...(extended ? ['delegated', 'cssHover', 'appeared'] : [])]);
        const node = integer(c.node, 1, 2147483647);
        if (seen.has(node) || typeof c.visible !== 'boolean' || typeof c.enabled !== 'boolean')
            return fail();
        seen.add(node);
        const tag = token(c.tag, tags), role = token(c.role, roles);
        const direct = [...new Set(list(c.listeners, 32).map(x => normalize(token(x, types))))].sort();
        const inferred = new Set();
        if (['button', 'a', 'summary', 'label'].includes(tag) || ['button', 'tab', 'link', 'radio', 'checkbox', 'switch'].includes(role))
            inferred.add('click');
        if (['input', 'textarea', 'select'].includes(tag)) {
            inferred.add('change');
            inferred.add('blur');
            if (tag !== 'select' && ['textbox', 'searchbox'].includes(role))
                inferred.add('input');
        }
        // 祖先监听不证明子控件实际触发该处理器；限定冒泡事件，单独展示，不当作直接监听。
        if (extended && (typeof c.cssHover !== 'boolean' || typeof c.appeared !== 'boolean'))
            return fail();
        const delegated = extended ? [...new Set(list(c.delegated, 32).map(x => normalize(token(x, ['click', 'mouseover', 'pointerover', 'change', 'input', 'focusout']))))].sort() : [];
        const hints = extended ? { delegated, cssHover: c.cssHover === true, appeared: c.appeared === true,
            candidates: [...new Set([...delegated, ...(c.cssHover ? ['hover'] : [])])].sort() } : undefined;
        const events = [...new Set([...direct, ...inferred])].sort();
        return { node, tag, role, visible: c.visible, enabled: c.enabled, direct, events, ...(hints ? { hints } : {}),
            state: !c.visible || !c.enabled ? 'unavailable' : events.length ? 'candidate' : 'unknown' };
    });
    const kinds = list(p.resources, 512).map(x => token(x, resources));
    return { kind: 'runtime-hints', controls, sourceMapCount: integer(p.sourceMapCount, 0, 512),
        resourceCounts: Object.fromEntries(resources.map(k => [k, kinds.filter(x => x === k).length])),
        formalReady: false, expectations: [], unknowns: ['delegated-events', 'dynamic-effects', 'business-oracle'] };
}
