import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { courseTarget, oldTarget, reviewedFixtureBytes } from './reviewed-dispatch-assets.js';
const digest = (x) => 'sha256:' + createHash('sha256').update(x).digest('hex');
/** 固定合成文档，单个离线浏览器；只保留已实际观察的转换，不提供任意输入。 */
export async function runBoundedOptionSession(shutdown, advance, target = oldTarget) {
    if (process.platform !== 'darwin')
        throw Error('lab-platform-unavailable');
    const signal = AbortSignal.any([shutdown, AbortSignal.timeout(45000)]), bytes = reviewedFixtureBytes('normal', target), sessionId = randomUUID();
    const dir = await mkdtemp('/private/tmp/testops-loopback-');
    try {
        const home = join(dir, 'home'), tmp = join(dir, 'tmp'), wrapper = join(dir, 'chrome');
        await mkdir(home, { mode: 0o700 });
        await mkdir(tmp, { mode: 0o700 });
        await writeFile(wrapper, "#!/bin/sh\nexec /usr/bin/sandbox-exec -p '(version 1) (allow default) (deny network* (local ip \"*:*\") (remote ip \"*:*\") )' '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' \"$@\"\n", { flag: 'wx', mode: 0o700 });
        const browser = await chromium.launch({ executablePath: wrapper, timeout: 8000, env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' }, args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'] });
        const abort = () => { void browser.close().catch(() => { }); };
        signal.addEventListener('abort', abort, { once: true });
        try {
            signal.throwIfAborted();
            const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
            let violations = 0;
            await ctx.route('**/*', r => { violations++; return r.abort(); });
            await ctx.routeWebSocket('**/*', s => { violations++; return s.close(); });
            const page = await ctx.newPage();
            page.setDefaultTimeout(2500);
            ctx.on('page', p => { violations++; void p.close().catch(() => { }); });
            page.on('download', d => { violations++; void d.cancel().catch(() => { }); });
            const url = 'data:text/html;base64,' + bytes.toString('base64');
            await page.goto(url, { waitUntil: 'load' });
            const browserVersion = browser.version(), viewport = await page.evaluate(() => {
                const w = globalThis;
                return { width: w.innerWidth, height: w.innerHeight, dpr: w.devicePixelRatio };
            });
            if (viewport.width !== 1280 || viewport.height !== 720 || viewport.dpr !== 1)
                throw Error('lab-viewport-mismatch');
            // 只在已经按字节核准的夹具中按标准控件和当前选项发现动作；调用方不能提供地址、选择器或选项值。
            const control = page.getByRole('combobox'), field = page.locator('input:not([type]),input[type="text"]');
            if (await control.count() !== 1 || await field.count() !== 1 || !await control.isVisible() || !await control.isEnabled())
                throw Error('loopback-control-mismatch');
            const labelOf = (el) => {
                const node = el;
                return (node.getAttribute('aria-label') ?? Array.from(node.labels ?? []).map(x => x.textContent).join(' ')).trim();
            };
            const controlLabel = await control.evaluate(labelOf);
            const choices = await control.getByRole('option', { includeHidden: true }).allTextContents();
            if (!controlLabel || choices.length !== 2 || new Set(choices).size !== 2 || choices.some(x => !x.trim() || x.length > 64))
                throw Error('loopback-options-ambiguous');
            const snap = async () => {
                signal.throwIfAborted();
                if (violations || page.url() !== url || await field.count() !== 1 || await control.count() !== 1)
                    throw Error('loopback-observation-boundary');
                const state = { label: await field.evaluate(labelOf), isVisible: await field.isVisible(), enabled: await field.isEnabled(), required: await field.evaluate(el => el.required) };
                if (!state.label || state.label.length > 64)
                    throw Error('loopback-label-unavailable');
                return { ...state, stateDigest: digest(JSON.stringify(state)), observationId: randomUUID() };
            };
            const selected = () => control.evaluate(el => el.selectedIndex);
            let current = await snap();
            const transitions = [];
            for (let generation = 0; generation <= 3; generation++) {
                const index = await selected();
                if (index !== generation % 2 || current.isVisible !== (index === 1) || current.required !== (index === 1))
                    throw Error('lab-unexpected-state');
                const next = 1 - index, optionLabel = choices[next];
                const ticket = generation === 3 ? null : { sessionId, targetId: target === oldTarget ? 'fixed-dispatch' : courseTarget, stateId: current.stateDigest, observationId: current.observationId, controlId: randomUUID(), optionId: randomUUID(), generation };
                const frame = { ticket, generation, remaining: 3 - generation, stateId: current.stateDigest, observationId: current.observationId, controlLabel, fieldLabel: current.label, visible: current.isVisible, required: current.required, enabled: current.enabled, browserVersion, viewport, selectedLabel: choices[index], optionLabel: ticket ? optionLabel : null, transitions: [...transitions], formal: false, executedTest: false, networkRequests: 0 };
                await advance(frame, signal);
                signal.throwIfAborted();
                if (!ticket)
                    return;
                if ((await snap()).stateDigest !== current.stateDigest || await selected() !== index || await control.evaluate(labelOf) !== controlLabel || JSON.stringify(await control.getByRole('option', { includeHidden: true }).allTextContents()) !== JSON.stringify(choices))
                    throw Error('lab-stale-observation');
                await control.selectOption({ label: optionLabel });
                const after = await snap();
                if (await selected() !== next || current.stateDigest === after.stateDigest)
                    throw Error('lab-transition-missing');
                transitions.push({ from: current.observationId, to: after.observationId, fromState: current.stateDigest, toState: after.stateDigest, optionLabel, generation });
                current = after;
            }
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
