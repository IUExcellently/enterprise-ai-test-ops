const roleList = ['link', 'button', 'summary', 'tab', 'tabpanel', 'menu', 'menuitem', 'navigation', 'main', 'dialog', 'toolbar', 'region', 'form', 'search', 'table', 'list', 'listitem', 'group', 'heading', 'textbox', 'searchbox', 'combobox', 'listbox', 'option', 'checkbox', 'radio', 'switch', 'slider', 'spinbutton', 'file', 'status', 'alert'];
const fieldList = ['text', 'textarea', 'email', 'tel', 'url', 'number', 'search', 'radio', 'checkbox', 'select', 'multiselect', 'date', 'datetime-local', 'month', 'week', 'time', 'range', 'file', 'rich-text', 'combobox', 'listbox', 'switch', 'slider', 'spinbutton', 'searchbox', 'textbox'];
const reject = () => { throw Error('functional-structure-unavailable'); };
const pathPattern = /^\/(?:[A-Za-z][A-Za-z0-9_-]{0,39}(?:\/[A-Za-z][A-Za-z0-9_-]{0,39}){0,5}\/?)?$/u;
const syntheticSources = new WeakMap();
/** 仅接受由可信装配方持有并原样提供给无脚本离线会话的静态合成文档。
 * 发布者用专用属性逐元素声明公开词，而非从未知页面正文推断隐私性。
 * 字符与数量限制只控制输出大小，不证明来源可信；不得传入实际业务响应。
 */
export function createSyntheticSemanticScope(origin, html) {
    permitScope({ origin });
    if (typeof html !== 'string' || html.length > 512 * 1024)
        return reject();
    const names = new Set();
    // 只识别规范的双引号声明。还要在观测时匹配当前元素的真实属性和语义名称。
    for (const m of html.matchAll(/ data-testops-public-label="([^"<>]{1,48})"/gu)) {
        const n = m[1];
        if (/^[\p{L}\p{N}][\p{L}\p{N} _：:（）()·/.-]{0,47}$/u.test(n))
            names.add(n);
        if (names.size > 64)
            return reject();
    }
    const token = Object.freeze({});
    syntheticSources.set(token, { origin, labels: [...names] });
    return { origin, syntheticSource: token };
}
function permitScope(s) {
    const origin = new URL(s.origin);
    const labels = s.allowedLabels ?? [];
    if (origin.origin !== s.origin || !['http:', 'https:'].includes(origin.protocol) ||
        !(origin.hostname.endsWith('.test') || origin.hostname.endsWith('.invalid') || origin.hostname === '127.0.0.1') ||
        !Array.isArray(labels) || labels.length > 64 || !labels.every(x => typeof x === 'string' && x.length <= 48 &&
        /^[\p{L}\p{N}][\p{L}\p{N} _：:（）()·/.-]{0,47}$/u.test(x)))
        return reject();
    return [...new Set(labels)];
}
/** 仅供已隔离的合成会话。名称来自可信宿主批准的小词表，没有词表便没有名称。
 * 不采集输入值、页面全文、原始选择器、属性字典或认证材料；返回的序号不能跨快照执行。
 */
export async function readFunctionalStructure(page, scope) {
    const labels = permitScope(scope);
    const trusted = scope.syntheticSource === undefined ? undefined : syntheticSources.get(scope.syntheticSource);
    if (scope.syntheticSource !== undefined && trusted?.origin !== scope.origin)
        return reject();
    const synthetic = trusted !== undefined, publicNames = trusted?.labels ?? [], bindings = scope.includeNativeBindings === true;
    if (new URL(page.url()).origin !== scope.origin)
        return reject();
    const result = await page.evaluate(({ origin, labels, publicNames, synthetic, bindings, roles, fields }) => {
        const w = globalThis;
        const doc = w.document;
        if (doc.location.origin !== origin || !doc.body)
            throw Error('functional-structure-unavailable');
        const controls = [];
        const known = new Set(labels);
        const published = new Set(publicNames), nodes = new Map();
        const summaries = bindings ? Array.from(doc.querySelectorAll('summary')).slice(0, 769) : [];
        const pick = (s) => typeof s === 'string' && s.length <= 64 && known.has(s.trim()) ? s.trim() : null;
        const direct = (e, choose = pick) => {
            // 仅看短小的直接文本节点，绝不序列化富文本、后代输入值或整个区域。
            let cur = e.firstChild;
            for (let n = 0; cur && n < 8; n++, cur = cur.nextSibling) {
                if (cur.nodeType === 3) {
                    const label = choose(cur.nodeValue);
                    if (label)
                        return label;
                }
            }
            return null;
        };
        const get = (e, n) => e.getAttribute(n);
        const flag = (e, n) => get(e, n) === 'true' ? true : get(e, n) === 'false' ? false : null;
        const ancestor = (e, fn) => {
            let p = e;
            for (let n = 0; p && n < 32; n++, p = p.parentElement)
                if (fn(p))
                    return true;
            return p !== null;
        };
        const isVisible = (e) => {
            if (ancestor(e, p => p.hasAttribute('hidden') || p.hasAttribute('inert') || get(p, 'aria-hidden') === 'true'))
                return false;
            if (!e.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true }))
                return false;
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < w.innerHeight && r.right > 0 && r.left < w.innerWidth;
        };
        const regionTags = { FORM: 'form', NAV: 'navigation', DIALOG: 'dialog', ASIDE: 'region', MAIN: 'main', TABLE: 'table', FIELDSET: 'group', DETAILS: 'group', SECTION: 'region' };
        const region = (e) => {
            let p = e.parentElement;
            for (let n = 0; p && n < 32; n++, p = p.parentElement) {
                const role = get(p, 'role');
                if (role && ['form', 'navigation', 'dialog', 'region', 'main', 'table', 'menu', 'tabpanel', 'toolbar', 'search', 'group'].includes(role))
                    return role;
                if (Object.hasOwn(regionTags, p.tagName))
                    return regionTags[p.tagName];
            }
            return 'document';
        };
        const tags = { ...{ A: 'link', BUTTON: 'button', SUMMARY: 'summary', TEXTAREA: 'textbox', FORM: 'form', NAV: 'navigation', MAIN: 'main', DIALOG: 'dialog', TABLE: 'table', UL: 'list', OL: 'list', LI: 'listitem', DETAILS: 'group', FIELDSET: 'group', SELECT: 'combobox' } };
        const asRole = (e) => {
            const tag = e.tagName;
            const explicit = roles.find(i => i === get(e, 'role'));
            if (explicit)
                return explicit;
            if (tag === 'A' && !e.hasAttribute('href'))
                return null;
            if (tag === 'INPUT') {
                const type = get(e, 'type')?.toLowerCase() ?? 'text';
                if (type === 'hidden' || type === 'password')
                    return null;
                return type === 'search' ? 'searchbox' : type === 'number' ? 'spinbutton' : type === 'range' ? 'slider' : type === 'file' ? 'file' :
                    (type === 'checkbox' || type === 'radio') ? type : ['submit', 'reset', 'button', 'image'].includes(type) ? 'button' : 'textbox';
            }
            if (tag === 'SELECT' && e.hasAttribute('multiple'))
                return 'listbox';
            if (/^H[1-6]$/u.test(tag))
                return 'heading';
            if (e.hasAttribute('contenteditable') && get(e, 'contenteditable') !== 'false')
                return 'textbox';
            return Object.hasOwn(tags, tag) ? tags[tag] : null;
        };
        const quantity = (v, len) => {
            if (v === null || v.length > 12 || !(/^-?\d+(?:\.\d+)?$/u.test(v)))
                return null;
            const n = Number(v);
            return Math.abs(n) <= 1000000 && (!len || (Number.isInteger(n) && n >= 0)) ? n : null;
        };
        const field = (e, role) => {
            let t = role;
            if (e.tagName === 'INPUT')
                t = get(e, 'type')?.toLowerCase() ?? 'text';
            else if (e.tagName === 'SELECT')
                t = e.hasAttribute('multiple') ? 'multiselect' : 'select';
            else if (e.tagName === 'TEXTAREA')
                t = 'textarea';
            else if (e.hasAttribute('contenteditable') && get(e, 'contenteditable') !== 'false')
                t = 'rich-text';
            const type = fields.find(f => f === t);
            if (!type)
                return null;
            const options = [];
            if (e.tagName === 'SELECT' && e.options && e.options.length <= 32) {
                for (let i = 0; i < e.options.length; i++) {
                    const o = e.options[i];
                    if (!o || ancestor(o, p => p.hasAttribute('hidden') || get(p, 'aria-hidden') === 'true'))
                        continue;
                    const v = pick(get(o, 'label')) ?? direct(o);
                    if (v && !options.includes(v) && options.length < 8)
                        options.push(v);
                }
            }
            return { type, required: e.hasAttribute('required') || flag(e, 'aria-required') === true, readOnly: e.hasAttribute('readonly') || flag(e, 'aria-readonly') === true,
                multiple: e.hasAttribute('multiple') || flag(e, 'aria-multiselectable') === true, invalid: flag(e, 'aria-invalid'),
                minLength: quantity(get(e, 'minlength'), true), maxLength: quantity(get(e, 'maxlength'), true),
                min: quantity(get(e, 'min') ?? get(e, 'aria-valuemin'), false), max: quantity(get(e, 'max') ?? get(e, 'aria-valuemax'), false),
                placeholder: pick(get(e, 'placeholder')), options };
        };
        const href = (e) => {
            if (e.tagName !== 'A' || e.hasAttribute('download') || e.hasAttribute('target') || e.hasAttribute('ping') || e.hasAttribute('onclick'))
                return null;
            const raw = get(e, 'href');
            if (!raw || raw.length > 180 || /[?#%@\\\s]/u.test(raw))
                return null;
            try {
                const u = new URL(raw, doc.baseURI);
                return u.origin === origin && !u.username && !u.password &&
                    /^\/(?:[A-Za-z][A-Za-z0-9_-]{0,39}(?:\/[A-Za-z][A-Za-z0-9_-]{0,39}){0,5}\/?)?$/u.test(u.pathname) ? u.pathname : null;
            }
            catch {
                return null;
            }
        };
        const walk = doc.createTreeWalker(doc.body, 1);
        let e;
        let n = 0;
        while ((e = walk.nextNode())) {
            if (++n > 768)
                return { controls: [], authBlocked: false, truncated: true };
            const ac = get(e, 'autocomplete')?.toLowerCase() ?? '';
            if (e.tagName === 'INPUT' && (get(e, 'type')?.toLowerCase() === 'password' || /(?:^| )(?:one-time-code|current-password|new-password)(?: |$)/u.test(ac)))
                return { controls: [], authBlocked: true, truncated: false };
            const role = asRole(e);
            if (!role || !isVisible(e))
                continue;
            if (controls.length >= 64)
                return { controls: [], authBlocked: false, truncated: true };
            const label = e.labels?.[0];
            const declared = synthetic ? get(e, 'data-testops-public-label') : null;
            const safeName = (v) => pick(v) ?? (declared !== null && published.has(declared) && v === declared ? declared : null);
            const name = safeName(get(e, 'aria-label')) ?? (label && isVisible(label) ? direct(label) : null) ?? pick(get(e, 'title')) ??
                (['link', 'button', 'summary', 'tab', 'menuitem', 'heading', 'option'].includes(role) ? direct(e, safeName) : null);
            const id = 'c-' + String(controls.length + 1);
            let p = e.parentElement;
            let parentId = null;
            if (synthetic) {
                for (let j = 0; p && j < 32; j++, p = p.parentElement) {
                    if (nodes.has(p)) {
                        parentId = nodes.get(p);
                        break;
                    }
                }
                nodes.set(e, id);
            }
            const level = e.hasAttribute('aria-level') ? get(e, 'aria-level') : (/^H[1-6]$/u.test(e.tagName) ? e.tagName.slice(1) : null);
            const ordinal = bindings && e.tagName === 'SUMMARY' && !e.hasAttribute('role') && !e.hasAttribute('aria-expanded') &&
                e.parentElement?.tagName === 'DETAILS' && e === e.parentElement.querySelector(':scope > summary') ? summaries.indexOf(e) : -1;
            controls.push({ id, role, name, region: region(e),
                ...(synthetic ? { parentId, headingLevel: role === 'heading' && level !== null && /^[1-6]$/u.test(level) ? Number(level) : null } : {}),
                ...(ordinal >= 0 ? { nativeSummaryOrdinal: ordinal } : {}),
                disabled: e.matches(':disabled') || ancestor(e, p => flag(p, 'aria-disabled') === true), expanded: role === 'summary' && e.tagName === 'SUMMARY' && e.parentElement?.tagName === 'DETAILS' && e === e.parentElement.querySelector(':scope > summary') ? e.parentElement.hasAttribute('open') : flag(e, 'aria-expanded'),
                selected: flag(e, 'aria-selected') ?? flag(e, 'aria-pressed'), field: field(e, role), path: role === 'link' ? href(e) : null });
        }
        return { controls, authBlocked: false, truncated: false };
    }, { origin: scope.origin, labels, publicNames, synthetic, bindings, roles: roleList, fields: fieldList }).catch(reject);
    // 不信任页面脚本。继续约束回传到宿主的形状；不回显页面抛出的自由文本。
    if (new URL(page.url()).origin !== scope.origin || !Array.isArray(result.controls) || result.controls.length > 64 ||
        typeof result.authBlocked !== 'boolean' || typeof result.truncated !== 'boolean' ||
        ((result.authBlocked || result.truncated) && result.controls.length))
        return reject();
    const publicLabel = (v) => v === null || typeof v === 'string' && labels.includes(v);
    const tri = (v) => v === null || typeof v === 'boolean';
    const numeric = (v) => v === null || typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1000000;
    const exact = (v, keys) => Object.keys(v).sort().join(' ') === keys;
    if (!exact(result, 'authBlocked controls truncated') || !result.controls.every((c, i) => {
        if (!c)
            return false;
        const ordinal = c.nativeSummaryOrdinal;
        if (ordinal !== undefined && (!bindings || c.role !== 'summary' || !Number.isInteger(ordinal) || ordinal < 0 || ordinal >= 768))
            return false;
        if (synthetic && (c.parentId !== null && !result.controls.slice(0, i).some(p => p.id === c.parentId) ||
            c.headingLevel !== null && (c.role !== 'heading' || !Number.isInteger(c.headingLevel) || c.headingLevel < 1 || c.headingLevel > 6)))
            return false;
        if (!exact(c, ['disabled', 'expanded', 'field', 'id', 'name', 'path', 'region', 'role', 'selected', ...(synthetic ? ['headingLevel', 'parentId'] : []), ...(ordinal !== undefined ? ['nativeSummaryOrdinal'] : [])].sort().join(' ')) || c.id !== 'c-' + String(i + 1) || !roleList.includes(c.role) || (!publicLabel(c.name) && !(synthetic && typeof c.name === 'string' && publicNames.includes(c.name))) ||
            !['form', 'navigation', 'dialog', 'region', 'main', 'table', 'menu', 'tabpanel', 'toolbar', 'search', 'group', 'document'].includes(c.region) ||
            typeof c.disabled !== 'boolean' || !tri(c.expanded) || !tri(c.selected) ||
            c.path !== null && (c.role !== 'link' || typeof c.path !== 'string' || !pathPattern.test(c.path) || c.path.length > 180))
            return false;
        const f = c.field;
        return f === null || f && exact(f, 'invalid max maxLength min minLength multiple options placeholder readOnly required type') &&
            fieldList.includes(f.type) && [f.required, f.readOnly, f.multiple].every(v => typeof v === 'boolean') && tri(f.invalid) &&
            [f.minLength, f.maxLength, f.min, f.max].every(numeric) && publicLabel(f.placeholder) && Array.isArray(f.options) && f.options.length <= 8 && f.options.every(s => typeof s === 'string' && labels.includes(s));
    }))
        return reject();
    return result;
}
