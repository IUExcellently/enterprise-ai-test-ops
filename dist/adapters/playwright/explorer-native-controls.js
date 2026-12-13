/** 只在托管代码提供的固定合成页和固定词表上执行。不会把词表、宿主或页面的文本拼为选择器。 */
export async function inspectNativeControls(page, policy) {
    const all = page.locator('input,textarea,select,summary');
    const count = await all.count();
    if (count > 48)
        throw Error('lab-native-control-limit');
    const entries = [];
    for (let index = 0; index < count; index++) {
        const locator = all.nth(index);
        const info = await locator.evaluate(el => {
            const e = el, tag = e.tagName.toLowerCase();
            const name = e.getAttribute('aria-label') ?? (tag === 'summary' ? e.textContent : Array.from(e.labels ?? []).map(l => Array.from(l.childNodes).filter(n => n.nodeType === 3).map(n => n.textContent).join('')).join(' '));
            const kind = tag === 'input' ? e.type : tag === 'select' && e.multiple ? 'multiselect' : tag;
            const opts = Array.from(e.options ?? []);
            return { name: (name ?? '').trim(), kind: kind ?? 'unknown', required: !!e.required, disabled: !!e.disabled, readOnly: !!e.readOnly,
                min: e.getAttribute('min'), max: e.getAttribute('max'), maxLength: e.getAttribute('maxlength'),
                formName: e.form?.getAttribute('aria-label') ?? null, placeholder: e.getAttribute('placeholder'), minLength: e.getAttribute('minlength'), pattern: e.getAttribute('pattern'),
                selectedOptions: opts.filter(o => o.selected).map(o => o.label), focused: e.ownerDocument?.activeElement === el, validationSource: e.validity ? 'native-html' : null,
                checked: kind === 'radio' || kind === 'checkbox' ? !!e.checked : null, open: tag === 'summary' ? !!e.parentElement?.open : null,
                valid: e.validity?.valid ?? null, missing: e.validity?.valueMissing ?? null, options: opts.filter(o => !o.disabled).map(o => o.label),
                current: tag === 'select' ? opts.filter(o => o.selected).map(o => o.label).join(',') : e.value ?? '' };
        });
        if (!Object.hasOwn(policy, info.name))
            continue;
        const { current, ...field } = info;
        entries.push({ meta: { ...field, visible: await locator.isVisible() }, locator, current, index });
    }
    const candidates = [];
    for (const { meta: f, current } of entries) {
        if (!f.visible || f.disabled || f.readOnly || entries.filter(e => e.meta.name === f.name).length !== 1)
            continue;
        const add = (action, label, value) => candidates.push({ controlId: f.name, action, label, ...(value !== undefined ? { value } : {}) });
        const permitted = policy[f.name] ?? [];
        if (f.kind === 'summary')
            add(f.open ? 'close-detail' : 'open-detail', (f.open ? '收起' : '展开') + f.name);
        else if (f.kind === 'checkbox')
            add('toggle-checkbox', (f.checked ? '取消' : '勾选') + f.name);
        else if (f.kind === 'radio' && !f.checked)
            add('select-radio', '选中' + f.name);
        else if (f.kind === 'select')
            for (const v of f.options.filter(x => permitted.includes(x) && x !== current))
                add('select-option', f.name + '：' + v, v);
        else if (f.kind === 'multiselect') {
            if (f.selectedOptions.every(v => permitted.includes(v)))
                for (const v of f.options.filter(v => permitted.includes(v)))
                    add('toggle-option', (f.selectedOptions.includes(v) ? '移除' : '添加') + f.name + '：' + v, v);
        }
        else if (['text', 'search', 'textarea', 'number', 'date'].includes(f.kind)) {
            for (const v of permitted)
                if (v !== current && (f.kind !== 'date' || (/^\d{4}-\d{2}-\d{2}$/u.test(v) && (!f.min || v >= f.min) && (!f.max || v <= f.max))) && v.length <= 32 && (f.maxLength === null || v.length <= Number(f.maxLength)))
                    add('fill-approved', f.name + '：' + v, v);
            if (f.kind === 'search' && permitted.length)
                add(f.focused ? 'blur' : 'focus', (f.focused ? '移出' : '聚焦') + f.name);
            if (current && permitted.includes(current))
                add('clear', '清空' + f.name);
        }
    }
    return { fields: entries.map(e => e.meta), candidates, async apply(c) {
            if (!candidates.includes(c))
                throw Error('lab-native-candidate');
            const e = entries.find(x => x.meta.name === c.controlId);
            if (!e)
                throw Error('lab-native-control');
            const l = e.locator;
            switch (c.action) {
                case 'open-detail':
                case 'close-detail':
                    await l.click();
                    break;
                case 'toggle-checkbox':
                    await l.setChecked(!e.meta.checked);
                    break;
                case 'select-radio':
                    await l.check();
                    break;
                case 'select-option':
                    await l.selectOption({ label: c.value });
                    break;
                case 'toggle-option': {
                    const values = e.meta.selectedOptions.includes(c.value) ? e.meta.selectedOptions.filter(v => v !== c.value) : [...e.meta.selectedOptions, c.value];
                    await l.selectOption(values.map(label => ({ label })));
                    break;
                }
                case 'focus':
                    await l.focus();
                    break;
                case 'blur':
                    await l.blur();
                    break;
                case 'fill-approved':
                    await l.fill(c.value);
                    break;
                case 'clear':
                    await l.clear();
                    break;
                default: throw Error('lab-native-action');
            }
        } };
}
