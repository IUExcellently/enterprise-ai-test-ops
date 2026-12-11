import { finishTableCase, inspectTableBatch, recoverTableBatch, reserveTableCase, type TableBatchPlan, type TableCheckpoint } from './index.js';

type Result='passed'|'failed'|'safety-stop'|'indeterminate';
interface TrustedBatchSink {
  /** 调用方负责持有唯一批次租约；写盘须比较旧版本并在返回前持久化。 */
  persist: (previous:TableCheckpoint, next:TableCheckpoint)=>Promise<void>;
  /** 已接线且独立授权的确定性执行器才可实现该接口；不接收源码、Shell 或任意命令。 */
  observeAuthorized: (caseId:string, signal?:AbortSignal)=>Promise<Result>;
}

/** 受信单写手交接：在途记录先保守恢复，持久化运行预留后才交给执行器。 */
export async function superviseTableBatch(p:TableBatchPlan,start:TableCheckpoint,io:TrustedBatchSink,signal?:AbortSignal){
  let state=recoverTableBatch(p,start);
  if(state!==start)await io.persist(start,state);
  while(!signal?.aborted){
    const reserved=reserveTableCase(p,state);
    if(!reserved.id)break;
    await io.persist(state,reserved.checkpoint);
    let outcome:Result='indeterminate';
    if(!signal?.aborted){
      try {
        const reported=await io.observeAuthorized(reserved.id,signal);
        if(!signal?.aborted&&['passed','failed','safety-stop','indeterminate'].includes(reported))outcome=reported;
      }catch{ /* 调用一旦可能产生副作用，异常不转换为确定失败或重试。 */ }
    }
    const finished=finishTableCase(p,reserved.checkpoint,reserved.id,outcome);
    await io.persist(reserved.checkpoint,finished);
    state=finished;
  }
  return {checkpoint:state,rows:inspectTableBatch(p,state),interrupted:signal?.aborted===true};
}
