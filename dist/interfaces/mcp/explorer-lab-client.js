import { constants } from 'node:fs';
import { lstat, open, realpath } from 'node:fs/promises';
import { createConnection } from 'node:net';
import { basename, dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
function reject() { throw new Error('lab-client-unavailable'); }
// 不跟随清单链接；只接受固定临时目录及其同级套接字，不从环境变量选目标。
export async function readExplorerLabManifest(manifestPath) {
    try {
        const uid = process.getuid?.();
        const dir = dirname(manifestPath);
        const root = await realpath('/tmp');
        if (uid === undefined || dirname(dir) !== root || !/^testops-lab-[a-zA-Z0-9]{6}$/u.test(basename(dir)) ||
            manifestPath !== join(dir, 'session.json') || await realpath(dir) !== dir)
            reject();
        const d = await lstat(dir);
        if (!d.isDirectory() || d.uid !== uid || (d.mode & 0o7777) !== 0o700)
            reject();
        const fd = await open(manifestPath, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
            const f = await fd.stat();
            if (!f.isFile() || f.uid !== uid || f.nlink !== 1 || (f.mode & 0o7777) !== 0o600 || f.size > 2048)
                reject();
            const bytes = Buffer.alloc(2049);
            const { bytesRead } = await fd.read(bytes, 0, bytes.length, 0);
            if (bytesRead !== f.size)
                reject();
            const v = JSON.parse(bytes.toString('utf8', 0, bytesRead));
            const now = Date.now();
            if (!v || Object.keys(v).sort().join(',') !== 'expiresAtMs,socketPath,token,version' ||
                v.version !== 1 || v.socketPath !== join(dir, 'bridge.sock') || typeof v.token !== 'string' ||
                !/^[0-9a-f]{64}$/u.test(v.token) || !Number.isSafeInteger(v.expiresAtMs) ||
                v.expiresAtMs <= now || v.expiresAtMs > now + 120000)
                reject();
            const s = await lstat(v.socketPath);
            if (!s.isSocket() || s.uid !== uid || (s.mode & 0o7777) !== 0o600)
                reject();
            return v;
        }
        finally {
            await fd.close();
        }
    }
    catch {
        return reject();
    }
}
function frames(max, emit) {
    let pending = Buffer.alloc(0);
    let total = 0;
    return {
        accept(chunk) {
            total += chunk.length;
            if (total > 2 * 1024 * 1024)
                reject();
            const data = Buffer.concat([pending, chunk]);
            let pos = 0;
            for (;;) {
                const end = data.indexOf(10, pos);
                if (end < 0)
                    break;
                if (end - pos > max || end === pos)
                    reject();
                emit(data.subarray(pos, end));
                pos = end + 1;
            }
            pending = Buffer.from(data.subarray(pos));
            if (pending.length > max)
                reject();
        },
        end() { if (pending.length)
            reject(); }
    };
}
export async function runExplorerLabClient(manifestPath, input = process.stdin, output = process.stdout) {
    const m = await readExplorerLabManifest(manifestPath);
    await new Promise((resolve, fail) => {
        const socket = createConnection({ path: m.socketPath });
        let ready = false, done = false;
        const pending = new Set();
        const auth = setTimeout(() => finish(false), 3000);
        const deadline = setTimeout(() => finish(false), Math.max(0, m.expiresAtMs - Date.now()));
        function finish(ok) {
            if (done)
                return;
            done = true;
            clearTimeout(auth);
            clearTimeout(deadline);
            input.pause();
            input.off('data', fromInput);
            input.off('error', onError);
            input.off('end', onInputEnd);
            output.off('error', onError);
            socket.destroy();
            if (ok)
                resolve();
            else
                fail(new Error('lab-client-unavailable'));
        }
        function onError() { finish(false); }
        function envelope(line) {
            const msg = JSON.parse(line.toString('utf8'));
            if (!msg || typeof msg !== 'object' || Array.isArray(msg) || !('jsonrpc' in msg) || msg.jsonrpc !== '2.0')
                return reject();
            return msg;
        }
        function requestId(value) {
            if (typeof value === 'string' && value.length <= 96 || typeof value === 'number' && Number.isSafeInteger(value))
                return value;
            return reject();
        }
        const requests = frames(16384, line => {
            const request = envelope(line);
            if (typeof request.method !== 'string')
                return reject();
            if (Object.hasOwn(request, 'id')) {
                const id = requestId(request.id);
                if (pending.size >= 64 || pending.has(id))
                    return reject();
                pending.add(id);
            }
            socket.write(line);
            socket.write('\n');
        });
        const responses = frames(131072, line => {
            if (!ready) {
                if (line.toString() !== '{"ok":true}' || Date.now() >= m.expiresAtMs)
                    reject();
                ready = true;
                clearTimeout(auth);
                input.on('data', fromInput);
                input.once('end', onInputEnd);
                input.resume();
            }
            else {
                const response = envelope(line);
                if (!pending.delete(requestId(response.id)) || Object.hasOwn(response, 'result') === Object.hasOwn(response, 'error'))
                    return reject();
                output.write(line);
                output.write('\n');
            }
        });
        function fromInput(chunk) { try {
            requests.accept(Buffer.from(chunk));
        }
        catch {
            onError();
        } }
        function onInputEnd() { try {
            requests.end();
            socket.end();
        }
        catch {
            onError();
        } }
        input.pause();
        input.once('error', onError);
        output.once('error', onError);
        socket.once('connect', () => { socket.write(JSON.stringify({ token: m.token }) + '\n'); });
        socket.on('data', chunk => { try {
            responses.accept(chunk);
        }
        catch {
            onError();
        } });
        socket.once('end', () => { try {
            responses.end();
            finish(ready && pending.size === 0);
        }
        catch {
            onError();
        } });
        socket.once('error', onError);
        socket.once('close', () => finish(false));
    });
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
    try {
        if (process.argv.length !== 4 || process.argv[2] !== '--manifest' || !process.argv[3])
            reject();
        await runExplorerLabClient(process.argv[3]);
    }
    catch {
        process.stderr.write('lab-client-unavailable\n');
        process.exitCode = 1;
    }
}
