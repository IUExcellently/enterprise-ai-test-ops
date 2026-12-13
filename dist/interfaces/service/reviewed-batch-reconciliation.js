import { verify } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, openSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { dispatchHash } from '../../adapters/playwright/reviewed-dispatch-executor.js';
import { canonicalJson, isValidAssetId, parseAssetBytes } from '../../core/assets/index.js';
import { encodeReviewedBatchReport, validateReviewedBatchReport } from '../../core/table-batch-results/reviewed-dispatch-report.js';
import { openTableLedger } from '../../core/table-batch/ledger.js';
import { explicitScopePublicTrust } from '../../core/project-scope-review/detached.js';
import { loadReviewFile } from '../cli/review-bundle.js';
import { reviewedBatchLedgerBinding } from '../cli/reviewed-dispatch-batch.js';
import { readReviewedDispatchClosure } from '../cli/reviewed-dispatch-closure.js';
const deny = () => { throw Error('manual-reconciliation-denied'); };
const hash = (v) => dispatchHash(canonicalJson(v));
function read(path, max = 4096) {
    try {
        const s = lstatSync(path);
        if (!s.isFile() || s.uid !== process.getuid?.() || (s.mode & 0o077) !== 0)
            return deny();
        const v = parseAssetBytes(loadReviewFile(path, max), 'record.json', 'json');
        if (!v.ok || !v.value || typeof v.value !== 'object' || Array.isArray(v.value))
            return deny();
        return v.value;
    }
    catch (e) {
        if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
            return null;
        throw e;
    }
}
function signed(signature, trust, bytes) {
    const sig = Buffer.from(signature, 'base64url');
    if (sig.length !== 64 || sig.toString('base64url') !== signature || !verify(null, bytes, explicitScopePublicTrust(trust).key, sig))
        return deny();
}
function dead(pid) {
    if (typeof pid !== 'number' || !Number.isSafeInteger(pid) || pid <= 1)
        return deny();
    try {
        process.kill(pid, 0);
        return false;
    }
    catch (e) {
        return e instanceof Error && 'code' in e && e.code === 'ESRCH';
    }
}
/** 只读：托管者提供原始签署资产/账本链头，不采信消费者自述。进程身份只会保守阻断，不会触发 kill。 */
export async function inspectReviewedBatchRecovery(o) {
    const { directory, ledgerRoot, batchId, trust, runId } = o;
    for (const d of [directory, ledgerRoot]) {
        const s = lstatSync(d);
        if (!s.isDirectory() || realpathSync.native(d) !== d || s.uid !== process.getuid?.() || (s.mode & 0o777) !== 0o700)
            return deny();
    }
    if (!/^[a-z0-9][a-z0-9_-]{0,95}$/u.test(batchId))
        return deny();
    const registration = read(join(directory, 'session.json')), global = read(join(ledgerRoot, 'registered-' + batchId + '.json'));
    if (!registration || !global || canonicalJson(global) !== canonicalJson(registration) || typeof registration.registeredAtMs !== 'number')
        return deny();
    const capsule = read(join(directory, 'recovery.json'), 512 * 1024);
    if (!capsule || capsule.version !== 1 || typeof capsule.signature !== 'string' || !Array.isArray(capsule.permits) || !isValidAssetId('TestRun', runId))
        return deny();
    // 必须先使用外部托管者钉住的公钥验签，再使用其中的路径；绝不相信现场自报公钥。
    const message = capsule.message, signature = capsule.signature;
    signed(signature, trust, Buffer.from(canonicalJson(message)));
    if (message.batchId !== batchId || message.root !== ledgerRoot || message.reviewerId !== trust.reviewerId ||
        message.keyDigest !== dispatchHash(explicitScopePublicTrust(trust).key.export({ format: 'der', type: 'spki' })) ||
        message.purpose !== 'owned-reviewed-serial-batch-v1' || !Array.isArray(message.rows) || message.rows.length < 1 || message.rows.length > 16 ||
        capsule.permits.length !== message.rows.length)
        return deny();
    const prepared = { message, plan: { reviewDigest: hash(message), maxCases: message.maxCases, maxUnits: message.maxUnits,
            cases: message.rows.map(r => ({ id: r.id, dependsOn: r.dependsOn, units: r.units })) } };
    if (registration.reviewDigest !== prepared.plan.reviewDigest || registration.batchId !== batchId)
        return deny();
    const i = message.rows.findIndex(r => r.expected.runId === runId), row = message.rows[i], permit = capsule.permits[i];
    if (!row || !permit || hash(permit) !== row.permitDigest || permit.message.runId !== runId ||
        permit.message.approvalDigest !== row.expected.stageEApprovalDigest)
        return deny();
    const accepted = read(join(directory, 'reserved.json'));
    if (accepted && canonicalJson(accepted) !== canonicalJson(registration))
        return deny();
    const spend = read(join(row.ledger, 'dispatch-' + permit.message.approvalDigest.slice(7) + '.json'));
    if (spend && canonicalJson(spend) !== canonicalJson({ version: 1, state: 'spent-no-replay', runId,
        permitDigest: hash({ message: permit.message, sig: permit.signature }) }))
        return deny();
    const dispatched = read(join(row.ledger, 'dispatch-start-' + permit.message.approvalDigest.slice(7) + '.json'));
    if (dispatched && (!spend || canonicalJson(dispatched) !== canonicalJson({ version: 1, state: 'dispatch-boundary-crossed', runId, permitDigest: spend.permitDigest })))
        return deny();
    let ledger;
    try {
        lstatSync(join(ledgerRoot, batchId));
        ledger = await openTableLedger(ledgerRoot, reviewedBatchLedgerBinding({ batchId }, signature, prepared), prepared.plan);
    }
    catch (e) {
        if (!(e instanceof Error && 'code' in e && e.code === 'ENOENT') || o.expectedHead !== null)
            return deny();
    }
    if (ledger && !o.expectedHead)
        return deny();
    const snapshot = await ledger?.read(o.expectedHead ?? undefined), head = snapshot?.head ?? null;
    const events = snapshot?.history.map(r => r.event) ?? [], reserve = events.find(e => e.op === 'reserve' && e.id === row.id), finish = events.find(e => e.op === 'finish' && e.id === row.id);
    if ((spend && !reserve) || (reserve && (!accepted || reserve.op !== 'reserve' || reserve.runId !== runId)))
        return deny();
    let receipt = null;
    if (spend)
        try {
            receipt = readReviewedDispatchClosure(row.output, row.expected);
        }
        catch { /* 不完整或被篡改的证据永不补登。 */ }
    if (receipt && !dispatched)
        return deny();
    if (finish && (finish.op !== 'finish' || !receipt || finish.proof?.runDigest !== hash(receipt) || finish.outcome !== receipt.outcome ||
        finish.proof.runId !== runId || canonicalJson(finish.proof.evidenceRefs) !== canonicalJson([receipt.evidenceId])))
        return deny();
    const workerExited = dead(registration.pid), notice = { purpose: 'manual-reconcile-no-replay-v1', directory, ledgerRoot, batchId: batchId,
        reviewDigest: prepared.plan.reviewDigest, runId, head, permitDigest: spend?.permitDigest ?? null, dispatchBoundaryRecorded: !!dispatched, workerPid: registration.pid, workerExited, permitReviewerId: permit.message.reviewerId, permitKeyDigest: permit.message.reviewerKeyDigest,
        nativeDigest: receipt?.nativeDigest ?? null, outcome: receipt?.outcome ?? null };
    const settled = read(join(directory, 'settled.json'));
    if (settled) {
        const report = validateReviewedBatchReport(read(join(directory, 'report.json'), 2 ** 20));
        if (!snapshot || !accepted || canonicalJson(settled) !== canonicalJson({ ...registration, head, reportDigest: encodeReviewedBatchReport(report).digest }) ||
            report.batchId !== batchId || report.ledgerHead !== head)
            return deny();
        if (canonicalJson(report.cases.map(q => q.caseId)) !== canonicalJson([...message.rows.map(q => q.id), ...(message.excluded ?? []).map(q => q.id)]) ||
            (message.excluded ?? []).some(pin => {
                const q = report.cases.find(c => c.caseId === pin.id);
                return !q || q.reason !== 'explicit-excluded' || q.assetDigest !== pin.digest || q.caseVersion !== pin.version;
            }))
            return deny();
        const c = report.cases.find(x => x.caseId === row.id);
        if (!c || c.planDigest !== row.expected.planDigest || c.caseVersion !== row.expected.casePin.version ||
            (c.runId !== null && (!receipt || !finish || c.runId !== runId || c.caseGate !== receipt.gate || c.evidenceId !== receipt.evidenceId || c.evidenceDigest !== receipt.evidenceDigest)) ||
            (c.runId === null && receipt))
            return deny();
        if (receipt && canonicalJson(c.assertions.map(q => ({ id: q.id, stepId: q.stepId, kind: q.kind, expected: q.expected, actual: q.actual, passed: q.passed, observedAt: q.observedAt }))) !== canonicalJson(receipt.assertions))
            return deny();
        if (receipt)
            return { state: 'native-complete-service-settled', notice, noticeDigest: hash(notice), replayAllowed: false };
    }
    const stamped = read(join(directory, 'reconciled-' + runId + '.json'));
    const state = stamped ? 'manual-marker-present' : receipt ? 'native-complete-unreconciled' : dispatched ? 'dispatched-outcome-unknown' : spend ? 'spent-dispatch-unconfirmed' : reserve ? 'reserved-permit-unconfirmed' :
        accepted ? 'batch-accepted-case-not-reserved' : 'not-accepted-here';
    return { state, notice, noticeDigest: hash(notice), replayAllowed: false };
}
/** 只写独立、不可覆盖的单 Run 人工结论；保留原账本及锁。绝不派发或补写虚假历史。 */
export async function recordReviewedBatchRecovery(o, review) {
    const result = await inspectReviewedBatchRecovery(o), r = result.notice;
    if (result.state !== 'native-complete-unreconciled')
        return deny();
    checkIndependent(o, r, review.trust);
    signed(review.signature, review.trust, Buffer.from(canonicalJson(r)));
    const fd = openSync(join(o.directory, 'reconciled-' + o.runId + '.json'), 'wx', 0o600);
    try {
        writeFileSync(fd, JSON.stringify({ notice: r, reviewerId: review.trust.reviewerId, signature: review.signature }) + '\n');
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
    const d = openSync(o.directory, 'r');
    try {
        fsyncSync(d);
    }
    finally {
        closeSync(d);
    }
    return { state: 'native-complete-manually-reconciled', nativeDigest: r.nativeDigest, runId: r.runId, head: r.head, replayAllowed: false };
}
function checkIndependent(o, r, repairTrust) {
    const key = explicitScopePublicTrust(repairTrust).key.export({ type: 'spki', format: 'der' });
    if (!r.workerExited || !r.nativeDigest || !r.outcome || r.permitReviewerId === repairTrust.reviewerId ||
        r.permitKeyDigest === dispatchHash(key) || o.trust.reviewerId === repairTrust.reviewerId ||
        explicitScopePublicTrust(o.trust).key.export({ type: 'spki', format: 'der' }).equals(key))
        return deny();
}
/** 独立审核公钥来自操作员。每次报告读取均重验原生证据、账本、原签署通知和签名；不改变运行、门禁或账本。 */
export async function readReviewedReconciliationReport(o, repairTrust) {
    const result = await inspectReviewedBatchRecovery(o), r = result.notice;
    if (result.state !== 'manual-marker-present')
        return deny();
    checkIndependent(o, r, repairTrust);
    const marker = read(join(o.directory, 'reconciled-' + o.runId + '.json'));
    if (!marker || Object.keys(marker).sort().join(',') !== 'notice,reviewerId,signature' ||
        marker.reviewerId !== repairTrust.reviewerId || typeof marker.signature !== 'string' || canonicalJson(marker.notice) !== canonicalJson(r))
        return deny();
    signed(marker.signature, repairTrust, Buffer.from(canonicalJson(r)));
    return { version: 1, state: 'native-complete-manually-reconciled', batchId: r.batchId, runId: r.runId,
        nativeDigest: r.nativeDigest, outcome: r.outcome, ledgerHead: r.head, noticeDigest: result.noticeDigest,
        reviewerId: repairTrust.reviewerId, batchGateUpdated: false, replayAllowed: false };
}
/** 完整批次交接报表：行集合来自原签名胶囊，逐行核对原账本与证据。人工结论单列，不得重算原门禁。 */
export async function readReviewedBatchHandoff(o, repairTrust) {
    for (const p of [o.directory, o.ledgerRoot]) {
        const st = lstatSync(p);
        if (!st.isDirectory() || realpathSync.native(p) !== p || st.uid !== process.getuid?.() || (st.mode & 0o777) !== 0o700)
            return deny();
    }
    const capsule = read(join(o.directory, 'recovery.json'), 512 * 1024);
    if (!capsule || typeof capsule.signature !== 'string')
        return deny();
    const m = capsule.message;
    signed(capsule.signature, o.trust, Buffer.from(canonicalJson(m)));
    if (!Array.isArray(m.rows) || !m.rows.length || m.rows.length > 16)
        return deny();
    const rows = [];
    for (const row of m.rows) {
        const input = { ...o, runId: row.expected.runId };
        const probe = await inspectReviewedBatchRecovery(input);
        const manual = probe.state === 'manual-marker-present' && repairTrust ? await readReviewedReconciliationReport(input, repairTrust) : null;
        const original = probe.state === 'native-complete-service-settled';
        rows.push({ caseId: row.id, runId: input.runId, state: manual?.state ?? probe.state,
            source: manual ? 'independent-manual' : original ? 'original-service' : 'pending',
            outcome: manual?.outcome ?? (original ? probe.notice.outcome : null), noticeDigest: manual?.noticeDigest ?? null });
    }
    const settled = read(join(o.directory, 'settled.json'));
    const originalReport = settled ? validateReviewedBatchReport(read(join(o.directory, 'report.json'), 2 ** 20)) : null;
    if (originalReport && (!settled || settled.reportDigest !== encodeReviewedBatchReport(originalReport).digest ||
        originalReport.batchId !== o.batchId || originalReport.ledgerHead !== o.expectedHead))
        return deny();
    return { version: 1, batchId: o.batchId, ledgerHead: o.expectedHead, originalReport, rows,
        batchGateUpdated: false, replayAllowed: false };
}
/** 只接受原服务正常结算；重新核对独立钉住的签署胶囊、当前链头和原生证据，不使用交接报表自报的环境。 */
export async function readSettledPersonnelBusiness(o) {
    const result = await inspectReviewedBatchRecovery(o);
    if (result.state !== 'native-complete-service-settled')
        return null;
    const capsule = read(join(o.directory, 'recovery.json'), 512 * 1024);
    if (!capsule || typeof capsule.signature !== 'string' || !Array.isArray(capsule.permits))
        return deny();
    const message = capsule.message;
    signed(capsule.signature, o.trust, Buffer.from(canonicalJson(message)));
    const i = message.rows.findIndex(r => r.expected.runId === o.runId), row = message.rows[i], permit = capsule.permits[i];
    if (hash(message) !== result.notice.reviewDigest || !row || !permit || hash(permit) !== row.permitDigest ||
        permit.message.targetId !== 'synthetic-personnel-search' || permit.message.roleId !== 'synthetic-guest' ||
        permit.message.viewportId !== 'desktop-1280x720')
        return deny();
    const receipt = readReviewedDispatchClosure(row.output, row.expected);
    if (receipt.nativeDigest !== result.notice.nativeDigest)
        return deny();
    return { row, receipt, permit: permit.message, batchId: message.batchId, reviewDigest: hash(message) };
}
