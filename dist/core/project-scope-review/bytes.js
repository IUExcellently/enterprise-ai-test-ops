import { digestTableBytes } from '../table-intake/review.js';
import { bindProjectScopeHandoff } from './index.js';
export const MAX_SCOPE_HANDOFF_FILE_BYTES = 1024 * 1024;
/** 只对已经读入的原始字节做一致性核对，不解析脚本、不执行，也不把阶段 D 的签名当作 E 审批。 */
export function inspectScopeHandoffBytes(prepared, scopeReceiptBytes, trust, plan, actualPlan, actualScript, now) {
    const handoff = bindProjectScopeHandoff(prepared, scopeReceiptBytes, trust, plan, now);
    const verify = (bytes, expected) => {
        if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > MAX_SCOPE_HANDOFF_FILE_BYTES ||
            digestTableBytes(bytes) !== expected)
            throw Error('project-handoff-file-bytes-rejected');
    };
    verify(actualPlan, handoff.binding.planDigest);
    verify(actualScript, handoff.binding.scriptDigest);
    return { ...handoff, actualPlanOrScriptBytesVerified: true,
        fileReview: 'matched-declared-digests', independentStageEApproval: 'not-granted',
        planSemanticsVerified: false, expectationConfirmation: 'not-granted' };
}
