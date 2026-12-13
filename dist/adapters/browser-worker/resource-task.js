import { createHash, randomUUID } from 'node:crypto';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
// 固定合成业务资源仅经内存传递，无读取任意路径或网络的入口。
const fixture = Buffer.from('{"quantities":[2,3,5]}');
const hash = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const pin = hash(fixture);
const invalid = () => { throw new Error('资源任务绑定不匹配'); };
export function evaluateResourceFrames(frames, task) {
    if (!Array.isArray(frames) || frames.length !== 2 || !/^[a-f0-9-]{36}$/.test(task))
        return invalid();
    const parts = frames.map((frame, i) => {
        if (!frame || typeof frame !== 'object')
            return invalid();
        const f = frame;
        if (Object.keys(f).sort().join(',') !== 'bytes,id,index,task' || f.id !== 'quantity-list-v1' || f.task !== task ||
            f.index !== i || !(f.bytes instanceof Uint8Array) || f.bytes.length !== (i === 0 ? 10 : fixture.length - 10))
            return invalid();
        return Buffer.from(f.bytes);
    });
    const data = Buffer.concat(parts);
    if (hash(data) !== pin)
        return invalid();
    const values = JSON.parse(data.toString()).quantities;
    return { protocol: 'fixed-resource-v1', task, state: 'completed', resourceDigest: pin, transferred: data.length,
        observations: { count: values.length, total: values.reduce((a, b) => a + b, 0) }, formalReady: false, consumedPermit: false, nativeRun: null, evidenceCount: 0 };
}
const input = workerData;
if (!isMainThread && input && typeof input === 'object' && 'mode' in input && input.mode === 'fixed-resource-v1' &&
    'frames' in input && 'task' in input && typeof input.task === 'string' && parentPort) {
    parentPort.postMessage(evaluateResourceFrames(input.frames, input.task));
}
/** 受信宿主复算固定工程任务结果。无操作许可消费、浏览器、磁盘证据或正式运行。 */
export async function runFixedResourceTask(signal) {
    if (signal?.aborted)
        throw new Error('资源任务已取消');
    const task = randomUUID();
    const frames = [fixture.subarray(0, 10), fixture.subarray(10)].map((bytes, index) => ({ bytes, index, id: 'quantity-list-v1', task }));
    const expected = evaluateResourceFrames(frames, task);
    const w = new Worker(new URL(import.meta.url), { workerData: { mode: 'fixed-resource-v1', task, frames }, env: {}, execArgv: [],
        resourceLimits: { maxOldGenerationSizeMb: 32 } });
    try {
        await new Promise((resolve, reject) => {
            let verified = false;
            const fail = () => reject(new Error('资源工作器未完成或结果未核验'));
            const timer = setTimeout(fail, 3000);
            const clear = () => { clearTimeout(timer); signal?.removeEventListener('abort', fail); };
            signal?.addEventListener('abort', fail, { once: true });
            w.on('message', (reply) => { if (verified || JSON.stringify(reply) !== JSON.stringify(expected))
                fail();
            else
                verified = true; });
            w.once('error', () => { clear(); fail(); });
            w.once('exit', code => { clear(); if (code === 0 && verified)
                resolve();
            else
                fail(); });
        });
        return { ...expected, cleanup: 'worker-exited' };
    }
    finally {
        await w.terminate();
    }
}
