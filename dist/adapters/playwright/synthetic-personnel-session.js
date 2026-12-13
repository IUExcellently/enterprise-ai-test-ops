import { createHash, randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { personnelSearchFixtureBytes, personnelTarget } from './personnel-search-fixture.js';
const samples = ['合成甲', '无匹配', ''];
export async function runPersonnelSession(shutdown, advance) {
    if (process.platform !== 'darwin')
        throw Error('lab-platform-unavailable');
    const signal = AbortSignal.any([shutdown, AbortSignal.timeout(45000)]), bytes = personnelSearchFixtureBytes(), sessionId = randomUUID();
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
            const box = page.getByRole('searchbox', { name: '人员查询', exact: true }), list = page.getByRole('list', { name: '查询结果', exact: true });
            const snap = async () => {
                signal.throwIfAborted();
                if (violations || page.url() !== url || await box.count() !== 1 || !await box.isEditable() || !await box.isVisible() || await list.count() !== 1 || !await list.isVisible())
                    throw Error('lab-observation-boundary');
                const query = await box.inputValue(), results = await list.getByRole('listitem').allTextContents();
                if (!samples.some(s => s === query) || results.length > 3 || results.some(x => !['合成甲', '合成乙', '合成丙'].includes(x)))
                    throw Error('lab-observation-boundary');
                return { query, results, stateId: createHash('sha256').update(JSON.stringify([query, results])).digest('hex') };
            };
            let current = await snap(), observationId = randomUUID();
            const transitions = [];
            for (let generation = 0; generation <= 4; generation++) {
                const remaining = 4 - generation;
                const candidates = (remaining ? samples.filter(s => s !== current.query) : []).map(value => ({ value, label: value || '清空查询', ticket: { sessionId, targetId: personnelTarget, stateId: current.stateId, observationId, candidateId: randomUUID(), generation } }));
                const selected = await advance({ ...current, sessionId, targetId: personnelTarget, observationId, generation, remaining, candidates: candidates.map(({ label, ticket }) => ({ label, ticket })), transitions: [...transitions], browserVersion, viewport, networkRequests: 0, formal: false }, signal);
                if (!remaining)
                    return;
                signal.throwIfAborted();
                const match = candidates.find(c => c.ticket.candidateId === selected);
                if (!match || (await snap()).stateId !== current.stateId)
                    throw Error('lab-stale-observation');
                await box.fill(match.value);
                current = await snap();
                if (current.query !== match.value)
                    throw Error('lab-transition-missing');
                const next = randomUUID();
                transitions.push({ from: observationId, to: next, candidateId: match.ticket.candidateId });
                observationId = next;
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
