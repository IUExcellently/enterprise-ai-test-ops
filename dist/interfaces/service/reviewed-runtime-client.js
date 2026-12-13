import { randomUUID } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { createConnection } from 'node:net';
import { dirname, isAbsolute } from 'node:path';
import { parseAssetBytes, isValidAssetId } from '../../core/assets/index.js';
import { loadReviewFile } from '../cli/review-bundle.js';
const deny = () => { throw Error('reviewed-runtime-consumer-rejected'); };
const object = (x) => x && typeof x === 'object' && !Array.isArray(x) ? x : deny();
const validTask = (v) => typeof v === 'string' && /^[A-Za-z0-9_-]{1,96}$/u.test(v);
function endpoint(file) {
    const absolute = realpathSync.native(file), st = lstatSync(file);
    const uid = process.getuid?.();
    if (uid === undefined || st.uid !== uid || !st.isFile() || (st.mode & 0o077) !== 0)
        return deny();
    const parse = parseAssetBytes(loadReviewFile(absolute, 2048), 'reviewed-runtime-endpoint.json', 'json');
    if (!parse.ok)
        return deny();
    const v = object(parse.value), { socketPath, token, taskId } = v;
    if (Object.keys(v).sort().join(',') !== 'socketPath,taskId,token,version' || v.version !== 1 ||
        typeof socketPath !== 'string' || !isAbsolute(socketPath) || Buffer.byteLength(socketPath) > 100 ||
        typeof token !== 'string' || !/^[a-f0-9]{64}$/u.test(token) || !validTask(taskId))
        return deny();
    const dir = dirname(socketPath), ds = lstatSync(dir), ss = lstatSync(socketPath);
    if (realpathSync.native(dir) !== dir || realpathSync.native(socketPath) !== socketPath || !ds.isDirectory() || !ss.isSocket() ||
        [ds, ss].some(s => s.uid !== uid || (s.mode & 0o077) !== 0))
        return deny();
    return { socketPath, token, taskId };
}
function readResponse(raw, id) {
    const r = object(raw);
    if (r.version !== 1 || r.id !== id || typeof r.ok !== 'boolean')
        return deny();
    if (!r.ok)
        return { ok: false, code: 'request-rejected' };
    const d = object(r.data), state = d.state;
    if (state !== 'ready' && state !== 'running' && state !== 'completed' && state !== 'indeterminate')
        return deny();
    if (state === 'completed') {
        if (typeof d.runId !== 'string' || !isValidAssetId('TestRun', d.runId) ||
            (d.gate !== 'passed' && d.gate !== 'blocked') || (d.status !== 'Passed' && d.status !== 'Failed'))
            return deny();
        return { ok: true, state, runId: d.runId, gate: d.gate, status: d.status };
    }
    return { ok: true, state };
}
/** 一次请求只发送一次。断开后结果可能未知，不能自动重发 submit。 */
export async function callReviewedRuntime(op, file) {
    const auth = endpoint(file), id = randomUUID();
    const msg = JSON.stringify({ version: 1, id, op, token: auth.token, ...(op === 'health' ? {} : { taskId: auth.taskId }) }) + '\n';
    return new Promise((resolve, reject) => {
        const socket = createConnection(auth.socketPath), chunks = [];
        let size = 0;
        const timer = setTimeout(() => socket.destroy(Error('runtime-response-unknown')), 5000);
        timer.unref();
        socket.once('connect', () => socket.write(msg));
        socket.on('data', (b) => {
            size += b.length;
            if (size > 4096) {
                socket.destroy(Error('runtime-response-too-large'));
                return;
            }
            chunks.push(b);
        });
        socket.once('end', () => {
            try {
                const response = Buffer.concat(chunks);
                if (!response.length || response.at(-1) !== 10 || response.indexOf(10) !== response.length - 1)
                    return deny();
                const parsed = parseAssetBytes(response, 'reviewed-runtime-response.json', 'json');
                if (!parsed.ok)
                    return deny();
                resolve(readResponse(parsed.value, id));
            }
            catch (e) {
                reject(e instanceof Error ? e : Error('runtime-response-unknown'));
            }
        });
        socket.once('error', reject);
        socket.once('close', () => { clearTimeout(timer); reject(Error('runtime-response-unknown')); });
    });
}
