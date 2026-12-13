// 专用 Linux 来宾内的具体 Chromium 宿主。调用者必须通过既有受信控制面装配；不能从任务数据建立信任。
import { chromium } from 'playwright-core';
import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, openSync, readFileSync, readlinkSync, readSync, realpathSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';
import { tmpdir } from 'node:os';
const deny = () => { throw Error('linux-protected-host-denied'); };
const keys = ['task', 'plan', 'permit', 'policy', 'target', 'timeoutMs'];
function matches(a, b) {
    return Object.keys(a).length === keys.length && keys.every(k => Object.hasOwn(a, k) && a[k] === b[k]);
}
function privateDirectory(path) {
    const st = lstatSync(path);
    if (realpathSync.native(path) !== path || !st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o777) !== 0o700)
        deny();
}
function filePin(path, digest) {
    if (!isAbsolute(path) || realpathSync.native(path) !== path)
        deny();
    for (let dir = dirname(path);; dir = dirname(dir)) {
        const st = lstatSync(dir);
        if (st.uid !== 0 || (st.mode & 0o022) !== 0 || !st.isDirectory())
            deny();
        if (dir === '/')
            break;
    }
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        const st = fstatSync(fd);
        if (!st.isFile() || st.uid !== 0 || (st.mode & 0o022) !== 0 || (st.mode & 0o111) === 0 || st.size < 1 || st.size > 1024 ** 3)
            deny();
        const sum = createHash('sha256'), buffer = Buffer.alloc(65536);
        let n = 0, total = 0;
        while ((n = readSync(fd, buffer, 0, buffer.length, null)) > 0) {
            total += n;
            if (total > st.size)
                deny();
            sum.update(buffer.subarray(0, n));
        }
        if (total !== st.size || 'sha256:' + sum.digest('hex') !== digest)
            deny();
        return { ino: st.ino, dev: st.dev };
    }
    finally {
        closeSync(fd);
    }
}
export function createLinuxProtectedTaskHost(registration) {
    const r = Object.freeze({ ...registration, task: Object.freeze({ ...registration.task }) });
    if (!/^sha256:[0-9a-f]{64}$/u.test(r.executableDigest) || !/^\d+(?:\.\d+){3}$/u.test(r.browserVersion) ||
        !/^net:\[\d+\]$/u.test(r.networkNamespace) || !/^mnt:\[\d+\]$/u.test(r.mountNamespace) ||
        !Number.isSafeInteger(r.task.timeoutMs) || r.task.timeoutMs < 1 || r.task.timeoutMs > 30000)
        deny();
    let state = 'fresh', active, pid, pin;
    const platform = () => {
        if (process.platform !== 'linux' || process.getuid?.() === 0 || process.getuid?.() === undefined || process.geteuid?.() !== process.getuid?.() ||
            tmpdir() !== r.privateTemp)
            deny();
        privateDirectory(r.privateTemp);
        if (readlinkSync('/proc/self/ns/net') !== r.networkNamespace || readlinkSync('/proc/self/ns/mnt') !== r.mountNamespace)
            deny();
    };
    const verifyBoundary = (browser, task) => {
        if (!matches(task, r.task) || !pid || !pin || active !== browser || !browser.isConnected())
            return deny();
        const id = pid;
        platform();
        const root = '/proc/' + id, st = statSync(root + '/exe');
        if (st.ino !== pin.ino || st.dev !== pin.dev || readlinkSync(root + '/exe') !== r.executable ||
            readlinkSync(root + '/ns/net') !== r.networkNamespace || readlinkSync(root + '/ns/mnt') !== r.mountNamespace)
            deny();
        const args = readFileSync(root + '/cmdline', 'utf8').split('\0');
        if (args.some(v => /^--(?:no-sandbox|disable-(?:setuid-sandbox|seccomp-filter-sandbox|namespace-sandbox|gpu-sandbox)|ignore-certificate-errors|single-process)(?:=|$)/u.test(v)))
            deny();
        const profiles = args.filter(v => v.startsWith('--user-data-dir=')).map(v => v.slice('--user-data-dir='.length));
        const profile = profiles[0];
        if (profiles.length !== 1 || !profile || dirname(profile) !== r.privateTemp)
            return deny();
        privateDirectory(profile);
        r.assertLiveIsolation(id, r.task);
    };
    return {
        verifyTask(task) {
            if (state !== 'fresh' || !matches(task, r.task))
                return deny();
            state = 'spent';
            platform();
            r.assertAdmission(r.task);
            pin = filePin(r.executable, r.executableDigest);
            state = 'admitted';
        },
        verifyBoundary,
        async withBrowser(signal, use) {
            if (state !== 'admitted')
                return deny();
            state = 'spent';
            const limit = AbortSignal.any([signal, AbortSignal.timeout(r.task.timeoutMs)]);
            limit.throwIfAborted();
            platform();
            r.assertAdmission(r.task);
            // Playwright 通过匿名管道管理进程；每次启动在专用 TMPDIR 创建新的私有 profile，不允许额外参数或继承凭证。
            const browser = await chromium.launch({ executablePath: r.executable, chromiumSandbox: true, headless: true, timeout: r.task.timeoutMs,
                env: { HOME: r.privateTemp, TMPDIR: r.privateTemp, XDG_CACHE_HOME: join(r.privateTemp, 'cache'), LANG: 'C' },
                handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false });
            const abort = () => { void browser.close().catch(() => { }); };
            limit.addEventListener('abort', abort, { once: true });
            try {
                limit.throwIfAborted();
                if (browser.version() !== r.browserVersion)
                    deny();
                const cdp = await browser.newBrowserCDPSession();
                try {
                    const info = await cdp.send('SystemInfo.getProcessInfo');
                    const ids = info.processInfo.filter(p => p.type === 'browser');
                    const candidate = ids[0]?.id;
                    if (ids.length !== 1 || !candidate || !Number.isSafeInteger(candidate) || candidate < 2)
                        return deny();
                    pid = candidate;
                }
                finally {
                    await cdp.detach();
                }
                active = browser;
                verifyBoundary(browser, r.task);
                limit.throwIfAborted();
                const result = await use(browser);
                limit.throwIfAborted();
                verifyBoundary(browser, r.task);
                return result;
            }
            finally {
                active = undefined;
                pid = undefined;
                limit.removeEventListener('abort', abort);
                await browser.close();
            }
        },
    };
}
