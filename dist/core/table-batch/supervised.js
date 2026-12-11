import { finishTableCase, inspectTableBatch, recoverTableBatch, reserveTableCase } from './index.js';
/** 受信单写手交接：在途记录先保守恢复，持久化运行预留后才交给执行器。 */
export async function superviseTableBatch(p, start, io, signal) {
    let state = recoverTableBatch(p, start);
    if (state !== start)
        await io.persist(start, state);
    while (!signal?.aborted) {
        const reserved = reserveTableCase(p, state);
        if (!reserved.id)
            break;
        await io.persist(state, reserved.checkpoint);
        let outcome = 'indeterminate';
        if (!signal?.aborted) {
            try {
                const reported = await io.observeAuthorized(reserved.id, signal);
                if (!signal?.aborted && ['passed', 'failed', 'safety-stop', 'indeterminate'].includes(reported))
                    outcome = reported;
            }
            catch { /* 调用一旦可能产生副作用，异常不转换为确定失败或重试。 */ }
        }
        const finished = finishTableCase(p, reserved.checkpoint, reserved.id, outcome);
        await io.persist(reserved.checkpoint, finished);
        state = finished;
    }
    return { checkpoint: state, rows: inspectTableBatch(p, state), interrupted: signal?.aborted === true };
}
