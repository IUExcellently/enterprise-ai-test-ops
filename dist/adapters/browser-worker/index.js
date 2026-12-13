// 诊断控制面不接收命令、URL、文件路径或任意动作；不能签发正式许可。
import { spawn } from 'node:child_process';
import { closeSync, openSync, readSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';
const v = 'testops-worker/1';
const digest = /^sha256:[a-f0-9]{64}$/u;
const token = /^[a-f0-9]{32}$/u;
const fields = (value, keys) => Object.keys(value).sort().join('|') === [...keys].sort().join('|') &&
    Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k));
// 只读取 Linux 内核为当前进程公开的固定状态文件，不接受路径，不返回原文。
export function decodeLinuxProcessControls(status) {
    function field(name) {
        const lines = status.split('\n').filter(line => line.startsWith(name + ':'));
        if (lines.length !== 1)
            return null;
        return lines[0].slice(name.length + 1).trim();
    }
    const privilege = field('NoNewPrivs');
    const seccomp = field('Seccomp');
    const effective = field('CapEff');
    return {
        noNewPrivileges: privilege === '1' ? true : privilege === '0' ? false : null,
        seccompFilter: seccomp === '2' ? true : seccomp === '0' || seccomp === '1' ? false : null,
        noEffectiveCapabilities: effective && /^[a-f0-9]{16}$/iu.test(effective) ? /^0+$/u.test(effective) : null,
    };
}
function linuxProcessControls() {
    if (process.platform !== 'linux')
        return null;
    let fd;
    try {
        fd = openSync('/proc/self/status', 'r');
        const buf = Buffer.alloc(32_769);
        let n = 0;
        while (n < buf.length) {
            const read = readSync(fd, buf, n, buf.length - n, null);
            if (read === 0)
                break;
            n += read;
        }
        return n < buf.length ? decodeLinuxProcessControls(buf.toString('utf8', 0, n)) : null;
    }
    catch {
        return null;
    }
    finally {
        if (fd !== undefined)
            closeSync(fd);
    }
}
export function inspectWorkerHost() {
    const platform = process.platform;
    const arch = process.arch;
    const nonRoot = typeof process.getuid === 'function' && process.getuid() !== 0;
    const candidate = platform === 'linux' && ['arm64', 'x64'].includes(arch) && nonRoot;
    return { protocol: v, platform, arch, nonRoot, linuxControls: linuxProcessControls(), candidate, formalReady: false,
        reason: candidate ? 'external-isolation-unverified' : 'unsupported-host',
        runtime: 'isolated-browser', operations: ['status', 'cancel', 'submit'] };
}
// 工程处理器与 stdio 诊断共用同一字段、会话挑战和预算校验。
export function decodeWorkerControl(bytes, session, challenge) {
    if (bytes.length > 2048)
        throw new Error('控制帧超限');
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw new Error('控制帧格式错误');
    const m = value;
    const base = ['protocol', 'session', 'challenge', 'action'];
    if (m.protocol !== v || m.session !== session || m.challenge !== challenge)
        throw new Error('工作器身份或挑战不匹配');
    if (m.action === 'submit') {
        if (!fields(m, [...base, 'task', 'plan', 'permit', 'policy', 'target', 'timeoutMs']) ||
            typeof m.task !== 'string' || !token.test(m.task) ||
            !['plan', 'permit', 'policy'].every(k => typeof m[k] === 'string' && digest.test(m[k])) ||
            m.target !== 'synthetic-personnel-search' || !Number.isSafeInteger(m.timeoutMs) ||
            Number(m.timeoutMs) <= 0 || Number(m.timeoutMs) > 30_000)
            throw new Error('任务范围或预算无效');
    }
    else if (!fields(m, base) || (m.action !== 'status' && m.action !== 'cancel'))
        throw new Error('未识别的工作器操作');
    return m;
}
export function createWorkerSession(now = Date.now) {
    const session = randomBytes(16).toString('hex');
    const challenge = randomBytes(16).toString('hex');
    const deadline = now() + 30_000;
    let state = 'ready';
    let remaining = 16;
    const response = () => ({ protocol: v, session, state, formalReady: false, consumedPermit: false,
        nativeRun: null, evidenceCount: 0, cleanup: 'nothing-started' });
    function exchange(bytes) {
        if (state === 'ready' && (now() >= deadline || remaining-- <= 0))
            state = 'expired';
        if (state !== 'ready')
            throw new Error('工作器会话已结束');
        const m = decodeWorkerControl(bytes, session, challenge);
        if (m.action === 'submit') {
            // 即使所有摘要格式正确，也不能替代独立受信环境验证。
            state = 'blocked';
        }
        else {
            if (m.action === 'cancel')
                state = 'cancelled';
        }
        return response();
    }
    return { hello: { ...inspectWorkerHost(), session, challenge }, exchange };
}
// 仅供受信宿主启动本包固定子进程；既不接受工作器路径，也不转发调用者的环境。
export async function runWorkerDiagnostic(action, signal) {
    if (action !== 'status' && action !== 'cancel' && action !== 'submit')
        throw new Error('未知诊断动作');
    if (signal?.aborted)
        throw new Error('工作器启动已取消');
    const entry = fileURLToPath(import.meta.url);
    const child = spawn(process.execPath, [entry, '--diagnostic-stdio-v1'], {
        cwd: '/', env: {}, stdio: ['pipe', 'pipe', 'ignore'], shell: false,
    });
    // 一次诊断仅允许一条请求/回复。未知状态不自动重试。
    return new Promise((resolve, reject) => {
        let failure;
        let frame = '';
        let session = '';
        let total = 0;
        let settled = false;
        const expected = action === 'submit' ? 'blocked' : action === 'cancel' ? 'cancelled' : 'ready';
        const stop = () => { failure ??= new Error('独立工作器通信失败或超时'); child.kill('SIGKILL'); };
        const timer = setTimeout(stop, 3000);
        signal?.addEventListener('abort', stop, { once: true });
        const cleanup = () => { clearTimeout(timer); signal?.removeEventListener('abort', stop); };
        child.on('error', () => { cleanup(); reject(new Error('独立工作器未启动')); });
        child.stdin.on('error', stop);
        child.stdout.on('data', (chunk) => {
            total += chunk.length;
            if (total > 2048 || failure)
                return stop();
            frame += chunk.toString('ascii');
            for (let pos = frame.indexOf('\n'); pos !== -1; pos = frame.indexOf('\n')) {
                const raw = frame.slice(0, pos);
                frame = frame.slice(pos + 1);
                try {
                    const m = JSON.parse(raw);
                    if (!m || typeof m !== 'object' || Array.isArray(m))
                        return stop();
                    const p = m;
                    if (p.protocol !== v || p.formalReady !== false || typeof p.session !== 'string' || !token.test(p.session))
                        return stop();
                    if (!session) {
                        if (typeof p.challenge !== 'string' || !token.test(p.challenge) ||
                            !fields(p, ['protocol', 'platform', 'arch', 'nonRoot', 'linuxControls', 'candidate', 'formalReady', 'reason',
                                'runtime', 'operations', 'session', 'challenge']) || p.runtime !== 'isolated-browser')
                            return stop();
                        session = p.session;
                        // 合成诊断摘要不是实际授权，实际工作器必须保守阻断。
                        const marker = 'sha256:' + '0'.repeat(64);
                        const fixture = action === 'submit' ? { task: '0'.repeat(32), target: 'synthetic-personnel-search',
                            plan: marker, permit: marker, policy: marker, timeoutMs: 1000 } : {};
                        child.stdin.end(JSON.stringify({ protocol: v, session, challenge: p.challenge, action, ...fixture }) + '\n');
                    }
                    else {
                        if (settled || p.session !== session || p.state !== expected || p.cleanup !== 'nothing-started' ||
                            p.consumedPermit !== false || p.evidenceCount !== 0 || p.nativeRun !== null ||
                            !fields(p, ['protocol', 'session', 'state', 'formalReady', 'consumedPermit', 'nativeRun', 'evidenceCount', 'cleanup']))
                            return stop();
                        settled = true;
                    }
                }
                catch {
                    return stop();
                }
            }
        });
        child.once('close', (code) => {
            cleanup();
            if (failure || !settled || code !== 0 || frame)
                return reject(failure ?? new Error('工作器输出不完整'));
            resolve({ state: expected, consumedPermit: false, evidenceCount: 0, nativeRun: null });
        });
    });
}
function serveDiagnostic() {
    const s = createWorkerSession();
    process.stdout.write(JSON.stringify(s.hello) + '\n');
    let size = 0;
    const chunks = [];
    const stop = () => { process.stdin.destroy(); process.exitCode = 2; };
    const timer = setTimeout(stop, 3000);
    timer.unref();
    process.stdin.on('data', (chunk) => {
        size += chunk.length;
        if (size > 2048)
            return stop();
        chunks.push(chunk);
    });
    process.stdin.once('end', () => {
        clearTimeout(timer);
        if (process.exitCode === 2)
            return;
        try {
            process.stdout.write(JSON.stringify(s.exchange(Buffer.concat(chunks))) + '\n');
        }
        catch {
            stop();
        }
    });
}
if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv.length === 3 &&
    process.argv[2] === '--diagnostic-stdio-v1')
    serveDiagnostic();
