import {digestTableBytes} from '../table-intake/review.js';
import {bindProjectScopeHandoff, type prepareProjectScope, type ProjectScopeTrust} from './index.js';

export const MAX_SCOPE_HANDOFF_FILE_BYTES=1024*1024;

/** 只对已经读入的原始字节做一致性核对，不解析脚本、不执行，也不把阶段 D 的签名当作 E 审批。 */
export function inspectScopeHandoffBytes(prepared:ReturnType<typeof prepareProjectScope>,scopeReceiptBytes:Uint8Array,
  trust:ProjectScopeTrust,plan:unknown,actualPlan:Uint8Array,actualScript:Uint8Array,now:number){
  const handoff=bindProjectScopeHandoff(prepared,scopeReceiptBytes,trust,plan,now);
  const verify=(bytes:Uint8Array,expected:string)=>{
    if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>MAX_SCOPE_HANDOFF_FILE_BYTES||
       digestTableBytes(bytes)!==expected)throw Error('project-handoff-file-bytes-rejected');
  };
  verify(actualPlan,handoff.binding.planDigest);
  verify(actualScript,handoff.binding.scriptDigest);
  return {...handoff,actualPlanOrScriptBytesVerified:true as const,
    fileReview:'matched-declared-digests' as const,independentStageEApproval:'not-granted' as const,
    planSemanticsVerified:false as const,expectationConfirmation:'not-granted' as const};
}
