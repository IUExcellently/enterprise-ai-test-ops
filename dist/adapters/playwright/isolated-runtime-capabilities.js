import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { lstat, mkdtemp, readFile, rmdir, unlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
const exec = promisify(execFile);
const systemReader = '/bin/cat', sandbox = '/usr/bin/sandbox-exec';
const sha = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const reject = () => { throw Error('isolated-runtime-request-denied'); };
const blocked = { runtime: 'isolated-runtime', browserIsolation: 'unverified', filesystemIsolation: 'unverified',
    browserNetworkIsolation: 'unverified', deployedWorker: false, formalExecution: false, untrustedTargetAuthorized: false };
const policyJob = { version: 1, kind: 'owned-file-policy-check', budget: 2 };
function jobIsFixed(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Reflect.ownKeys(v).length !== 3)
        return false;
    const d = Object.getOwnPropertyDescriptors(v);
    return Object.entries(policyJob).every(([key, value]) => d[key]?.enumerable && 'value' in d[key] && d[key].value === value);
}
async function fingerprint(path) {
    const s = await lstat(path);
    if (!s.isFile() || s.uid !== 0 || (s.mode & 0o022) !== 0 || s.size < 1 || s.size > 1024 * 1024)
        return reject();
    return sha(await readFile(path));
}
/** 固定探针只观察自己刚创建的两个随机文件。策略仅对这两个测试所处的私有目录作实证，不推断全机文件隔离。 */
async function disposeOwnedFiles(dir, paths) {
    for (const path of paths)
        try {
            await unlink(path);
        }
        catch (e) {
            if (!(e instanceof Error && 'code' in e && e.code === 'ENOENT'))
                throw e;
        }
    await rmdir(dir);
}
async function measure(signal) {
    if (process.platform !== 'darwin')
        return { ...blocked, status: 'unsupported-platform' };
    signal.throwIfAborted();
    const worker = await fingerprint(systemReader), launcher = await fingerprint(sandbox);
    const dir = await mkdtemp('/private/tmp/testops-owned-policy-');
    const allowed = join(dir, 'allowed'), denied = join(dir, 'denied');
    try {
        if (!/^\/private\/tmp\/testops-owned-policy-[a-zA-Z0-9]{6}$/u.test(dir))
            return reject();
        const challenge = randomBytes(24).toString('hex'), secret = randomBytes(24).toString('hex');
        await writeFile(allowed, challenge, { flag: 'wx', mode: 0o600 });
        await writeFile(denied, secret, { flag: 'wx', mode: 0o600 });
        // 先收紧专用根内读取，再仅放行本次允许的文件。不能作为陌生页面或宿主敏感目录的完整沙箱。
        const profile = '(version 1)(allow default)(deny network*)(deny file-read-data (subpath "' + dir + '"))' +
            '(allow file-read-data (literal "' + allowed + '"))(deny file-write*)';
        const read = (path) => exec(sandbox, ['-p', profile, systemReader, path], {
            timeout: 2000, killSignal: 'SIGKILL', maxBuffer: 1024, encoding: 'utf8', env: { LC_ALL: 'C', PATH: '/usr/bin:/bin' }, signal
        });
        const positive = await read(allowed);
        if (positive.stdout !== challenge || positive.stderr !== '')
            return reject();
        let refused = false;
        try {
            await read(denied);
        }
        catch (e) {
            // 拒绝进程启动、超时、信号或文件不存在均不能作为策略生效的证据。
            if (e instanceof Error && 'code' in e && e.code === 1 && 'stdout' in e && e.stdout === '' && 'stderr' in e &&
                e.stderr === 'cat: ' + denied + ': Operation not permitted\n')
                refused = true;
        }
        signal.throwIfAborted();
        if (!refused || worker !== await fingerprint(systemReader) || launcher !== await fingerprint(sandbox))
            return reject();
        return { ...blocked, status: 'verified-owned-file-policy', allowedReads: 1, deniedReads: 1,
            networkRequestsIssued: 0, workerDigest: worker, launcherDigest: launcher };
    }
    finally {
        // 不递归删除；若目录出现非本探针文件则保留并报错。
        await disposeOwnedFiles(dir, [allowed, denied]);
    }
}
/**
 * 可选隔离适配器：会话仅接受一次编译期固定的工程诊断。没有受信的浏览器环境时不会降级启动浏览器。
 * 不接受命令、路径、网址、注入模块或调用者自报的安全能力。
 */
export function openOwnedIsolationAdapter() {
    if (arguments.length)
        return reject();
    const cancel = new AbortController();
    let used = false;
    return Object.freeze({
        capabilities: Object.freeze({ ...blocked, supportedJob: policyJob.kind }),
        async run(job) {
            if (used || cancel.signal.aborted || !jobIsFixed(job))
                return reject();
            used = true;
            try {
                return await measure(AbortSignal.any([cancel.signal, AbortSignal.timeout(6000)]));
            }
            catch {
                return { ...blocked, status: 'policy-probe-unavailable' };
            }
        },
        close() { cancel.abort(); },
    });
}
export async function probeIsolatedRuntimeCapabilities() {
    if (arguments.length)
        return reject();
    const session = openOwnedIsolationAdapter();
    try {
        return await session.run(policyJob);
    }
    finally {
        session.close();
    }
}
