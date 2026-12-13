import { randomBytes } from 'node:crypto';
import { decodeWorkerControl, inspectWorkerHost } from './index.js';
import { runProtectedBrowserTask } from './protected-browser-task.js';
/** 只由受信宿主持有。调用者不能从控制帧提供宿主策略、页面原件、信任根或启动参数。 */
export function createProtectedWorkerSession(host, task, input) {
    const session = randomBytes(16).toString('hex'), challenge = randomBytes(16).toString('hex');
    const admitted = Object.freeze({ ...task });
    const entry = { ...input, original: Buffer.from(input.original), caseBytes: Buffer.from(input.caseBytes),
        planBytes: Buffer.from(input.planBytes), reference: structuredClone(input.reference), trusted: { ...input.trusted } };
    const stop = new AbortController(), signal = AbortSignal.any([stop.signal, AbortSignal.timeout(30000)]);
    let state = 'ready', remaining = 16;
    const hello = { ...inspectWorkerHost(), session, challenge };
    const receipt = () => ({ protocol: hello.protocol, session, state, formalReady: false, consumedPermit: false, nativeRun: null, evidenceCount: 0 });
    async function exchange(bytes) {
        signal.throwIfAborted();
        const frame = decodeWorkerControl(bytes, session, challenge);
        // 在预算耗尽后仍能取消，不额外启动任务；状态回读不传出度量数据。
        if (frame.action === 'cancel') {
            if (state !== 'ready' && state !== 'running')
                throw Error('工作器会话已结束');
            state = 'cancelled';
            stop.abort();
            return receipt();
        }
        if (remaining-- <= 0) {
            stop.abort();
            throw Error('工作器帧预算用尽');
        }
        if (frame.action === 'status')
            return receipt();
        if (state !== 'ready')
            throw Error('工作器任务不可重放');
        state = 'blocked';
        if (!Object.entries(admitted).every(([k, v]) => frame[k] === v))
            throw Error('工作器任务与宿主登记不一致');
        state = 'running';
        try {
            const observed = await runProtectedBrowserTask(host, admitted, entry, signal);
            signal.throwIfAborted();
            state = 'completed';
            return { ...receipt(), result: observed };
        }
        catch (error) {
            if (!stop.signal.aborted)
                state = 'blocked';
            throw error;
        }
    }
    return { hello, exchange };
}
