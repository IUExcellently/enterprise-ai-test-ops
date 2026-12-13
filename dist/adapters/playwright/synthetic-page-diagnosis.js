import { chromium } from 'playwright-core';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
/** 固定空白页工程诊断；仅保存枚举标记，不采集页面或原始进程日志。 */
export async function probeSyntheticPageDiagnosis() {
    const results = [];
    if (arguments.length)
        throw Error('diagnostic-no-input');
    if (process.env.TESTOPS_SYNTHETIC_PAGE_DIAGNOSIS !== '1')
        return { status: 'not-run', results };
    if (process.platform !== 'darwin' || process.arch !== 'arm64')
        return { status: 'unsupported', results };
    for (const [backend, exe] of [
        ['chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
        ['headless-shell', join(homedir(), 'Library/Caches/ms-playwright/chromium_headless_shell-1255/chrome-headless-shell-mac-arm64/chrome-headless-shell')]
    ]) {
        const dir = await mkdtemp('/private/tmp/testops-blank-diag-'), home = join(dir, 'home'), tmp = join(dir, 'tmp'), wrapper = join(dir, 'browser'), events = join(dir, 'events');
        let stage = 'locate', version = null, browser;
        try {
            if (await realpath(exe) !== exe || !/^[a-zA-Z0-9 /_.-]+$/u.test(exe))
                throw Error('diagnostic-backend');
            await mkdir(home, { mode: 0o700 });
            await mkdir(tmp, { mode: 0o700 });
            // awk 在专用匿名管道内识别固定措辞；原始 stderr 不写盘、不转发。
            await writeFile(wrapper, `#!/bin/bash
umask 077
exec 2> >(/usr/bin/awk '/sandbox initialization failed: Operation not permitted/ && !a++ {print "sandbox-init-eperm";fflush()} /GPU process exited unexpectedly: exit_code=5/ && !b++ {print "gpu-exit-5";fflush()} /The GPU process has crashed/ && !c++ {print "gpu-crashed";fflush()}' > '${events}')
exec /usr/bin/sandbox-exec -p '(version 1)(allow default)(deny network* (local ip "*:*") (remote ip "*:*"))' '${exe}' "$@"
`, { mode: 0o700, flag: 'wx' });
            stage = 'launch';
            browser = await chromium.launch({ executablePath: wrapper, chromiumSandbox: true, timeout: 6000, env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' }, args: ['--disable-background-networking', '--disable-component-update', '--disable-sync'] });
            version = browser.version();
            stage = 'context';
            const ctx = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false });
            ctx.setDefaultTimeout(3500);
            await ctx.route('**/*', r => r.abort());
            await ctx.routeWebSocket('**/*', s => s.close());
            stage = 'new-page';
            const pg = await ctx.newPage();
            if (pg.url() !== 'about:blank')
                throw Error('diagnostic-blank');
            stage = 'blank-ready';
        }
        catch { /* 阶段状态保留；原始异常可能包含路径或进程日志，不外发。 */ }
        finally {
            try {
                await browser?.close();
            }
            finally {
                try {
                    const tags = (await readFile(events, 'utf8')).split('\n').filter(v => ['sandbox-init-eperm', 'gpu-exit-5', 'gpu-crashed'].includes(v));
                    results.push({ backend, stage, version, markers: [...new Set(tags)] });
                }
                catch {
                    results.push({ backend, stage, version, markers: [] });
                }
                await rm(dir, { recursive: true, force: true });
            }
        }
    }
    return { status: results.every(r => r.stage === 'blank-ready') ? 'observed' : 'blocked', results };
}
