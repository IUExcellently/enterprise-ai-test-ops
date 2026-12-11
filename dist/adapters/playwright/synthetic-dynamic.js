import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
// 固定的公开合成资源与业务无关的观察器分开。调用者不能替换 HTML、脚本、来源或浏览器参数。
const specimens = {
    workshop: {
        markup: '<main><h1>课程预约</h1><form><label for="course">参加方式</label><select id="course"><option>请选择</option><option>线上</option><option>到场</option></select><section hidden><label for="place">教室</label><input required id="place"></section><output aria-label="结果"></output></form></main>',
        script: "const s=document.querySelector('select'),f=document.querySelector('section'),o=document.querySelector('output');s.addEventListener('input',()=>o.textContent='已选择');s.addEventListener('change',()=>f.hidden=s.selectedIndex!==2);",
    },
    dispatch: {
        markup: '<article><h1>物品配送</h1><fieldset><legend>交接信息</legend><select aria-label="交接方式"><option>待选择</option><option>柜台领取</option><option>上门配送</option><option>站点自取</option></select></fieldset><aside></aside><p role="status" aria-label="进度"></p></article>',
        script: "const s=document.querySelector('select'),p=document.querySelector('aside'),o=document.querySelector('[role=status]');s.oninput=()=>o.textContent='选项已更新';s.onchange=()=>{p.replaceChildren();if(s.selectedIndex===1||s.selectedIndex===2){const x=document.createElement('input');x.required=true;x.setAttribute('aria-label',s.selectedIndex===1?'取件编号':'配送地址');p.append(x)}};",
    },
};
const profile = '(version 1) (allow default) (deny network* (local ip "*:*") (remote ip "*:*"))';
const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const sha = (s) => createHash('sha256').update(s).digest('hex');
const fixedDoc = (id) => {
    const { markup, script } = specimens[id];
    const hash = createHash('sha256').update(script).digest('base64');
    return '<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-' + hash + '\'; form-action \'none\'; base-uri \'none\'; connect-src \'none\'">' + markup + '<script>' + script + '</script>';
};
const labelOf = (node) => {
    const e = node;
    return (e.getAttribute('aria-label') || Array.from(e.labels ?? []).map(l => l.textContent ?? '').join(' ')).trim().slice(0, 48);
};
async function observe(page) {
    const control = page.getByRole('combobox');
    if (await control.count() !== 1 || !await control.isVisible() || !await control.isEnabled())
        throw Error('dynamic-control-unavailable');
    const title = (await page.getByRole('heading', { level: 1 }).innerText()).trim().slice(0, 48);
    const name = await control.evaluate(labelOf);
    const options = await control.getByRole('option', { includeHidden: true }).allTextContents();
    if (!name || options.length < 2 || options.length > 6 || options.some(o => !o.trim() || o.length > 48) || new Set(options).size !== options.length)
        throw Error('dynamic-options-not-admissible');
    const selected = await control.evaluate(n => n.selectedIndex);
    const fields = [];
    for (const f of await page.getByRole('textbox').all()) {
        if (!await f.isVisible())
            continue;
        const label = await f.evaluate(labelOf);
        if (!label)
            throw Error('dynamic-field-label-missing');
        const missing = await f.evaluate(n => n.validity.valueMissing);
        fields.push({ label, missing });
    }
    const status = (await page.getByRole('status').innerText()).trim().slice(0, 48);
    const data = { title, name, options, selected, fields, status };
    return { ...data, stateDigest: 'sha256:' + sha(JSON.stringify(data)) };
}
/** 工程演示只消费本次会话真实发现的选项；没有面向宿主的可执行操作授权。 */
export async function runSyntheticDynamicLab(fixture, shutdown) {
    if (typeof fixture !== 'string' || !Object.hasOwn(specimens, fixture))
        throw Error('dynamic-fixture-not-approved');
    if (process.platform !== 'darwin')
        throw Error('dynamic-os-isolation-unavailable');
    const signal = shutdown ? AbortSignal.any([shutdown, AbortSignal.timeout(18000)]) : AbortSignal.timeout(18000);
    signal.throwIfAborted();
    const dir = await mkdtemp('/private/tmp/testops-dynamic-');
    try {
        const home = join(dir, 'home'), tmp = join(dir, 'tmp'), wrapper = join(dir, 'chrome');
        await mkdir(home, { mode: 0o700 });
        await mkdir(tmp, { mode: 0o700 });
        // Playwright 自行提供临时用户目录及管道；Chrome/后代继承禁 IP 策略，仍允许本机 Unix IPC。
        const launcher = '#!/bin/sh\nexec /usr/bin/sandbox-exec -p \'' + profile + '\' "' + chrome + '" "$@"\n';
        await writeFile(wrapper, launcher, { mode: 0o700, flag: 'wx' });
        // 本机 Chrome 开启双层沙箱时实际崩溃；本入口仅限包内固定脚本，不可作为不可信页面/脚本沙箱。
        const browser = await chromium.launch({ executablePath: wrapper, timeout: 8000, env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' }, args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'] });
        const abort = () => { void browser.close().catch(() => { }); };
        signal.addEventListener('abort', abort, { once: true });
        try {
            signal.throwIfAborted();
            const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false });
            let blocked = 0;
            await ctx.route('**/*', r => { blocked++; return r.abort(); });
            await ctx.routeWebSocket('**/*', ws => { blocked++; return ws.close(); });
            const page = await ctx.newPage();
            page.setDefaultTimeout(2500);
            ctx.on('page', other => { blocked++; void other.close().catch(() => { }); });
            page.on('download', x => { blocked++; void x.cancel().catch(() => { }); });
            await page.setContent(fixedDoc(fixture), { waitUntil: 'load' });
            const sessionId = randomUUID();
            const snapshot = async () => {
                signal.throwIfAborted();
                if (blocked || page.url() !== 'about:blank')
                    throw Error('dynamic-document-boundary');
                const state = await observe(page);
                return { ...state, observationId: randomUUID() };
            };
            const first = await snapshot(), observations = [first], transitions = [];
            if (first.selected !== 0)
                throw Error('dynamic-initial-choice');
            // 以实际观察到的选项数设定有界轮次；只遍历本页唯一、可见、已绑定的原生单选控件。
            for (const target of [...first.options.slice(1).map((_, i) => i + 1), 0]) {
                const previous = observations[observations.length - 1];
                const current = await snapshot();
                if (previous.stateDigest !== current.stateDigest || current.options[target] !== first.options[target])
                    throw Error('dynamic-stale-observation');
                const control = page.getByRole('combobox', { name: current.name, exact: true });
                if (await control.count() !== 1)
                    throw Error('dynamic-control-mismatch');
                await control.selectOption({ index: target });
                const next = await snapshot();
                if (next.stateDigest === previous.stateDigest || next.selected !== target || blocked)
                    throw Error('dynamic-transition-not-observed');
                observations.push(next);
                transitions.push({ sessionId, from: previous.observationId, to: next.observationId, fromState: previous.stateDigest, toState: next.stateDigest, action: 'choose-observed-option', optionOrdinal: target });
            }
            signal.throwIfAborted();
            return { fixture, sessionId, stop: 'complete', observations, transitions, blockedRequests: blocked, formalPassed: 0, executionAuthorization: 'not-granted' };
        }
        finally {
            signal.removeEventListener('abort', abort);
            await browser.close();
        }
    }
    finally {
        await rm(dir, { recursive: true, force: true });
    }
}
