import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { canonicalJson, isValidAssetId, parseAssetBytes } from '../../core/assets/index.js';
import { loadReviewFile } from './review-bundle.js';
const deny = () => { throw Error('reviewed-runtime-reconciliation-rejected'); };
function readMarker(dir, name, optional = false) {
    const path = join(dir, name);
    try {
        const st = lstatSync(path);
        if (st.uid !== process.getuid?.() || !st.isFile() || (st.mode & 0o077) !== 0)
            return deny();
        const parsed = parseAssetBytes(loadReviewFile(path, 1024), name, 'json');
        if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value))
            return deny();
        return parsed.value;
    }
    catch (e) {
        if (optional && e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return undefined;
        throw e;
    }
}
/** 只对账服务本机受理见证；不是授权的全局花费查询，不判定浏览器未执行。 */
export function inspectReviewedRuntimeMarkers(dir, expectedRunId, expectedApprovalDigest) {
    const st = lstatSync(dir);
    if (!isValidAssetId('TestRun', expectedRunId) || !/^sha256:[a-f0-9]{64}$/u.test(expectedApprovalDigest) ||
        !st.isDirectory() || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0 || realpathSync.native(dir) !== dir)
        return deny();
    const session = readMarker(dir, 'session.json') ?? deny(), reservation = readMarker(dir, 'reserved.json', true), settled = readMarker(dir, 'settled.json', true);
    if (Object.keys(session).sort().join(',') !== 'approvalDigest,runId,taskId' ||
        session.runId !== expectedRunId || session.approvalDigest !== expectedApprovalDigest || typeof session.taskId !== 'string' ||
        !/^[A-Za-z0-9_-]{1,96}$/u.test(session.taskId) ||
        (reservation && canonicalJson(session) !== canonicalJson(reservation)) || (settled && !reservation))
        return deny();
    if (settled && (Object.keys(settled).sort().join(',') !== 'gate,runId,state,status' ||
        settled.state !== 'completed' || settled.runId !== expectedRunId ||
        !(settled.gate === 'passed' && settled.status === 'Passed' || settled.gate === 'blocked' && settled.status === 'Failed')))
        return deny();
    const state = settled ? 'settlement-marker-present' : reservation ? 'reserved-unconfirmed' : 'no-local-reservation';
    return { state, runId: expectedRunId, executionVerified: false, replayAllowed: false,
        next: reservation ? 'operator-reconcile-native-run-and-permit' : 'operator-check-independent-permit-ledger' };
}
