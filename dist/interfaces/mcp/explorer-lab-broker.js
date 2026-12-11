import { spawn, spawnSync } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmod, mkdir, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
// 只提供公开合成夹具；同 UID 恶意进程不在此票据的隔离保证内。
// Chrome 初始化依赖本机 Unix Socket；在操作系统层拒绝所有 IP socket 方向，而不禁止其本机 IPC。
export const explorerWorkerProfile = '(version 1) (allow default) (deny network* (local ip "*:*") (remote ip "*:*"))';
const workerPath = fileURLToPath(new URL('../../../dist/interfaces/mcp/explorer-lab.js', import.meta.url));
const sandbox = '/usr/bin/sandbox-exec';
export async function startExplorerLabBroker() {
    if (process.platform !== 'darwin')
        throw Error('lab-service-unsupported');
    const dir = await mkdtemp('/private/tmp/testops-lab-');
    const socketPath = join(dir, 'bridge.sock'), manifestPath = join(dir, 'session.json');
    const home = join(dir, 'home'), tmp = join(dir, 'tmp'), token = randomBytes(32).toString('hex');
    const env = { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' };
    const clients = new Set();
    let child, exit, consumed = false, closing = false, workerFailed = false;
    let resolve, reject;
    const done = new Promise((ok, bad) => { resolve = ok; reject = bad; });
    void done.catch(() => { });
    const server = createServer();
    async function close() {
        if (closing)
            return done;
        closing = true;
        clearTimeout(timer);
        try {
            for (const s of clients)
                s.destroy();
            const stopped = server.listening ? new Promise(ok => server.close(() => ok())) : Promise.resolve();
            if (child) {
                const pid = child.pid;
                // 不能只看 leader 的退出码：工作器的进程组和继承的管道可能尚未退出。
                const kill = (signal) => { if (pid)
                    try {
                        process.kill(-pid, signal);
                    }
                    catch { /* 进程组可能已退出 */ } };
                child.stdin.end();
                const soft = setTimeout(() => kill('SIGTERM'), 500), hard = setTimeout(() => kill('SIGKILL'), 1500);
                let limit;
                try {
                    const closed = await Promise.race([exit?.then(() => true), new Promise(ok => { limit = setTimeout(() => ok(false), 2300); })]);
                    if (!closed) {
                        workerFailed = true;
                        child.stdin.destroy();
                        child.stdout.destroy();
                        child.stderr.destroy();
                        child.unref();
                    }
                }
                finally {
                    clearTimeout(soft);
                    clearTimeout(hard);
                    clearTimeout(limit);
                }
            }
            await stopped;
            // 唯一可清理的目录是本实例原子新建的目录，不接收调用方路径。
            await rm(dir, { recursive: true, force: true });
            if (workerFailed)
                reject(Error('lab-worker-failed'));
            else
                resolve();
        }
        catch {
            reject(Error('lab-service-cleanup-failed'));
        }
        return done;
    }
    const stop = () => { void close().catch(() => { }); };
    const expiresAtMs = Date.now() + 120000, timer = setTimeout(stop, 120000);
    try {
        await chmod(dir, 0o700);
        await mkdir(home, { mode: 0o700 });
        await mkdir(tmp, { mode: 0o700 });
        if (spawnSync(sandbox, ['-p', explorerWorkerProfile, '/usr/bin/true'], { env, cwd: home, stdio: 'ignore', timeout: 3000 }).status !== 0)
            throw Error('lab-service-isolation-unavailable');
        server.on('connection', s => {
            if (closing || consumed || clients.size >= 4) {
                s.destroy();
                return;
            }
            clients.add(s);
            let auth = Buffer.alloc(0), bound = false, bytes = 0, line = 0, output = 0;
            s.setTimeout(3000, () => s.destroy());
            s.on('error', () => s.destroy());
            s.on('close', () => { clients.delete(s); if (bound)
                stop(); });
            function forward(data) {
                bytes += data.length;
                for (const c of data) {
                    line = c === 10 ? 0 : line + 1;
                    if (line > 16384) {
                        s.destroy();
                        return;
                    }
                }
                if (bytes > 262144 || !child) {
                    s.destroy();
                    return;
                }
                child.stdin.write(data);
            }
            s.on('data', (raw) => {
                if (closing || Date.now() >= expiresAtMs) {
                    s.destroy();
                    return;
                }
                if (bound) {
                    forward(raw);
                    return;
                }
                const n = raw.indexOf(10), part = n < 0 ? raw : raw.subarray(0, n);
                if (auth.length + part.length > 128) {
                    s.destroy();
                    return;
                }
                auth = Buffer.concat([auth, part]);
                if (n < 0)
                    return;
                let parsed;
                try {
                    parsed = JSON.parse(auth.toString());
                }
                catch {
                    s.destroy();
                    return;
                }
                if (consumed || !parsed || typeof parsed !== 'object' || Object.keys(parsed).join() !== 'token' || !('token' in parsed) ||
                    typeof parsed.token !== 'string' || !/^[a-f0-9]{64}$/u.test(parsed.token) || !timingSafeEqual(Buffer.from(parsed.token), Buffer.from(token))) {
                    s.destroy();
                    return;
                }
                consumed = true;
                bound = true;
                s.setTimeout(0);
                for (const other of clients)
                    if (other !== s)
                        other.destroy();
                child = spawn(sandbox, ['-p', explorerWorkerProfile, process.execPath, workerPath, '--synthetic-only'], { env, cwd: home, detached: true, stdio: ['pipe', 'pipe', 'pipe'] });
                exit = new Promise(ok => child.once('close', (code, signal) => { if (!closing && (code !== 0 || signal !== null))
                    workerFailed = true; ok(); stop(); }));
                child.on('error', () => { if (!closing)
                    workerFailed = true; stop(); });
                child.stdin.on('error', stop);
                child.stderr.resume();
                child.once('spawn', () => { if (!closing)
                    s.write('{"ok":true}\n'); });
                child.stdout.on('data', (chunk) => { output += chunk.length; if (output > 1048576) {
                    s.destroy();
                    return;
                } s.write(chunk); });
                if (n + 1 < raw.length)
                    forward(raw.subarray(n + 1));
            });
        });
        await new Promise((ok, bad) => { server.once('error', bad); server.listen(socketPath, () => { server.off('error', bad); ok(); }); });
        server.on('error', stop);
        await chmod(socketPath, 0o600);
        await writeFile(manifestPath, JSON.stringify({ version: 1, socketPath, token, expiresAtMs }), { mode: 0o600, flag: 'wx' });
        return { manifestPath, close, done };
    }
    catch (error) {
        await close();
        throw error;
    }
}
const entry = process.argv[1];
if (entry && import.meta.url === pathToFileURL(entry).href) {
    if (process.argv.length !== 3 || process.argv[2] !== '--synthetic-only')
        process.exitCode = 2;
    else
        try {
            const broker = await startExplorerLabBroker();
            const stop = () => { void broker.close().catch(() => { process.exitCode = 1; }); };
            process.once('SIGINT', stop);
            process.once('SIGTERM', stop);
            process.stdout.write(JSON.stringify({ manifestPath: broker.manifestPath }) + '\n');
            try {
                await broker.done;
            }
            finally {
                process.off('SIGINT', stop);
                process.off('SIGTERM', stop);
            }
        }
        catch {
            process.stderr.write('lab-service-unavailable\n');
            process.exitCode = 1;
        }
}
