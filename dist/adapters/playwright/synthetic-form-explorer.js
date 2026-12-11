import { createHash, randomUUID } from 'node:crypto';
import { chromium } from 'playwright-core';
import { buildBlackboxGraph } from '../../core/project-blackbox-graph/index.js';
const entry = 'https://form-explorer.test/';
const fixtures = {
    'delivery-method': { title: '配送方式', empty: '请选择配送方式', one: '本地自提', two: '门店送达', first: '自提点', second: '送达时间' },
    'training-format': { title: '培训方式', empty: '请选择培训方式', one: '线上', two: '线下', first: '线上时段', second: '线下教室' },
};
const fieldIds = ['choice', 'first', 'second'];
const choices = ['option-empty', 'option-one', 'option-two'];
const digest = (v) => 'sha256:' + createHash('sha256').update(JSON.stringify(v)).digest('hex');
const fail = (code) => { throw Error(code); };
export function isSyntheticFormId(id) { return Object.hasOwn(fixtures, id); }
function documentFor(id) {
    // 无表单提交、脚本、事件处理器、外部资源或真实数据。关联字段由原生 CSS 状态真实显示。
    const f = fixtures[id];
    return `<!doctype html><meta charset="utf-8"><main><style>
    [data-field=first],[data-field=second]{display:none}
    main:has(option:nth-child(2):checked) [data-field=first],
    main:has(option:nth-child(3):checked) [data-field=second]{display:block}
    </style><fieldset><legend>${f.title}</legend><label>${f.title}
    <select required data-field="choice"><option value="">${f.empty}</option><option>${f.one}</option><option>${f.two}</option></select>
    </label><label data-field="first">${f.first}<input required></label>
    <label data-field="second">${f.second}<input required></label></fieldset></main>`;
}
function proposal(view, v) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).sort().join(',') !== 'action,controlId,fixtureId,observationId,optionId,sessionId,stateDigest')
        return -1;
    const p = v;
    if (p.action !== 'choose-option' || p.controlId !== 'choice' || p.fixtureId !== view.fixtureId || p.observationId !== view.observationId ||
        p.sessionId !== view.sessionId || p.stateDigest !== view.stateDigest || !view.candidates.some(x => x.optionId === p.optionId))
        return -1;
    return choices.findIndex(x => x === p.optionId);
}
/** 仅对安装包固定合成文档提议选项；不接受实际目标、输入值、DOM 定位或用户脚本。 */
export async function exploreSyntheticForm(id, decide, shutdown) {
    if (!isSyntheticFormId(id))
        return fail('synthetic-form-not-approved');
    const timeout = AbortSignal.timeout(12000), signal = shutdown ? AbortSignal.any([shutdown, timeout]) : timeout;
    const sessionId = 'form-' + randomUUID();
    const snapshots = [], actions = [];
    let stop = 'complete', requests = 0, pending = false, deniedRequests = 0;
    const finish = () => {
        const observations = snapshots.map(x => ({ routeId: 'native-form', roleId: 'synthetic', viewportId: 'css-1024x768', regions: ['form'],
            controls: x.fields.filter(f => f.visible).map(f => f.id), facets: [x.selection, ...x.fields.filter(f => f.visible && f.missing).map(f => 'missing-' + f.id)] }));
        const graph = observations.length ? buildBlackboxGraph({ version: 1, targetId: id, maxStates: 5, maxSteps: 4,
            observations, actions: actions.slice(0, observations.length - 1) }) : null;
        return { mode: 'fixed-synthetic-native-form', fixtureId: id, stop, requests, deniedRequests, snapshots, graph,
            unverifiedAction: pending, formal: false, executionAuthorization: 'not-granted', executedTests: 0, passed: 0 };
    };
    if (signal.aborted) {
        stop = 'deadline';
        return finish();
    }
    const browser = await chromium.launch({ channel: 'chrome', timeout: 10000, args: ['--disable-background-networking', '--disable-sync', '--disable-component-update'] });
    const close = () => { void browser.close().catch(() => { }); };
    signal.addEventListener('abort', close, { once: true });
    try {
        signal.throwIfAborted();
        const context = await browser.newContext({ offline: true, javaScriptEnabled: false, serviceWorkers: 'block', acceptDownloads: false,
            viewport: { width: 1024, height: 768 } });
        const page = await context.newPage();
        context.on('page', other => { deniedRequests++; void other.close().catch(() => { }); });
        page.on('download', download => { deniedRequests++; void download.cancel().catch(() => { }); });
        await context.routeWebSocket('**/*', socket => { deniedRequests++; return socket.close(); });
        await context.route('**/*', r => {
            const q = r.request();
            requests++;
            if (requests !== 1 || q.method() !== 'GET' || q.url() !== entry || !q.isNavigationRequest() || q.frame() !== page.mainFrame()) {
                deniedRequests++;
                return r.abort();
            }
            return r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', headers: {
                    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; connect-src 'none'; form-action 'none'; base-uri 'none'; object-src 'none'"
                },
                body: documentFor(id) });
        });
        await page.goto(entry, { waitUntil: 'load', timeout: 9000 });
        const sample = async () => page.evaluate(ids => {
            const doc = globalThis.document;
            const selector = 'select[data-field="choice"]', select = doc.querySelector(selector);
            if (!select || doc.querySelectorAll(selector).length !== 1 || select.options.length !== 3 || select.selectedIndex < 0 || select.selectedIndex > 2)
                throw Error('synthetic-form-shape-changed');
            return { selected: select.selectedIndex, fields: ids.map(id => {
                    const element = doc.querySelector(id === 'choice' ? selector : '[data-field="' + id + '"] input');
                    if (!element)
                        throw Error('synthetic-form-shape-changed');
                    const box = element.getBoundingClientRect(), visible = box.width > 0 && box.height > 0;
                    return { id, visible, required: element.required, blocked: element.disabled, missing: visible ? element.validity.valueMissing : null };
                }) };
        }, fieldIds);
        const decideWithin = async (view) => {
            signal.throwIfAborted();
            let notify = () => { };
            try {
                return await Promise.race([Promise.resolve().then(() => decide(structuredClone(view))), new Promise((_, no) => {
                        notify = () => no(Error('synthetic-form-deadline'));
                        signal.addEventListener('abort', notify, { once: true });
                    })]);
            }
            finally {
                signal.removeEventListener('abort', notify);
            }
        };
        for (let i = 0; i <= 4; i++) {
            signal.throwIfAborted();
            if (deniedRequests || page.url() !== entry) {
                stop = 'policy';
                break;
            }
            const current = await sample();
            if (deniedRequests || page.url() !== entry) {
                stop = 'policy';
                break;
            }
            pending = false;
            const view = { sessionId, fixtureId: id, observationId: 'obs-' + i, stateDigest: digest(current),
                selection: choices[current.selected], fields: current.fields,
                candidates: choices.flatMap((optionId, idx) => idx === current.selected || !current.fields[0]?.visible || current.fields[0].blocked ?
                    [] : [{ action: 'choose-option', controlId: 'choice', optionId }]) };
            snapshots.push(view);
            if (i === 4) {
                stop = 'budget';
                break;
            }
            const wanted = await decideWithin(view);
            if (wanted === null)
                break;
            const selection = proposal(view, wanted);
            if (selection < 0) {
                stop = 'denied';
                break;
            }
            if (digest(await sample()) !== view.stateDigest) {
                stop = 'drift';
                break;
            }
            signal.throwIfAborted();
            if (deniedRequests || page.url() !== entry) {
                stop = 'policy';
                break;
            }
            pending = true;
            // 独立固定实现，只改变受信原生选项索引，不发送事件，不读取输入值。
            const observed = await page.evaluate(({ previous, selection }) => {
                const doc = globalThis.document, el = doc.querySelector('select[data-field="choice"]');
                if (!el || !el.isConnected || el.disabled || el.options.length !== 3 || el.selectedIndex !== previous)
                    return false;
                const box = el.getBoundingClientRect();
                if (!box.width || !box.height)
                    return false;
                el.selectedIndex = selection;
                return el.selectedIndex === selection;
            }, { previous: current.selected, selection });
            if (!observed) {
                stop = 'drift';
                break;
            }
            const after = await sample();
            if (after.selected !== selection || digest(after) === view.stateDigest) {
                stop = 'drift';
                break;
            }
            actions.push('choose-option-choice');
        }
        return finish();
    }
    catch (e) {
        if (signal.aborted) {
            stop = 'deadline';
            return finish();
        }
        throw e;
    }
    finally {
        signal.removeEventListener('abort', close);
        await browser.close();
    }
}
/** 工程 CLI 固定三步，目标和操作不由脚本调用方指定。 */
export function runSyntheticFormLab(id, shutdown) {
    let step = 0;
    const sequence = ['option-one', 'option-two', 'option-empty'];
    return exploreSyntheticForm(id, view => {
        const optionId = sequence[step++];
        if (optionId === undefined)
            return null;
        const { sessionId, fixtureId, observationId, stateDigest } = view;
        return { sessionId, fixtureId, observationId, stateDigest, optionId, action: 'choose-option', controlId: 'choice' };
    }, shutdown);
}
