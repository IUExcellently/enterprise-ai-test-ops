import { createHash, verify } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { canonicalJson, indexAssets, parseAssetBytes } from '../../core/assets/index.js';
import { FixedPageUnavailable } from '../../adapters/playwright/synthetic-fixed-document.js';
import { resolveReviewedViewport } from '../../core/project-explorer/reviewed-viewport.js';
import { reviewedFixtureBytes } from '../../adapters/playwright/reviewed-dispatch-assets.js';
import { isJointPersonnelMode } from '../../core/ui-reference/personnel-scenario.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assessNativeJointBatch, jointAdmissionDigest } from '../../core/ui-reference/native-joint-gate.js';
import { renderNativeJointAssessment } from '../../core/ui-reference/native-joint-report.js';
import { createTableLedger, openTableLedger } from '../../core/table-batch/ledger.js';
import { inspectReviewedBatchRecovery, readSettledPersonnelBusiness } from './reviewed-batch-reconciliation.js';
import { loadReviewFile } from '../cli/review-bundle.js';
import { callReviewedBatchService } from './reviewed-batch-service.js';
import { assembleFormalUiArtifacts, runFormalUiInStoreWithAdmission } from './formal-ui-store.js';
import { jointUiPermitDigest, readJointUiNative } from './native-joint-ui-readback.js';
const hash = (v) => 'sha256:' + createHash('sha256').update(canonicalJson(v)).digest('hex');
const deny = () => { throw Error('native-joint-service-denied'); };
export function jointHostSigningBytes(s) { return Buffer.from(canonicalJson({ purpose: 'reserve-native-joint-v1', scope: s })); }
function privateDir(p) { const s = lstatSync(p); if (realpathSync(p) !== p || !s.isDirectory() || s.uid !== process.getuid?.() || (s.mode & 0o077) !== 0)
    deny(); }
function absent(p) { try {
    lstatSync(p);
    return false;
}
catch (e) {
    if (e instanceof Error && 'code' in e && e.code === 'ENOENT')
        return true;
    throw e;
} }
async function prepared(scope, a) {
    const s = structuredClone(scope), m = s.admission, pin = jointAdmissionDigest(m), bytes = jointHostSigningBytes(s);
    if (a.key.type !== 'public' || a.key.asymmetricKeyType !== 'ed25519' || typeof a.signature !== 'string' ||
        !/^[A-Za-z0-9_-]{86}$/u.test(a.signature) || !verify(null, bytes, a.key, Buffer.from(a.signature, 'base64url')))
        return deny();
    await assessNativeJointBatch(m, pin, () => Promise.resolve(null));
    const [b, u] = m.cases;
    if (m.cases.length !== 2 || b?.lane !== 'business' || u?.lane !== 'ui' || !Number.isSafeInteger(s.notBefore) || !Number.isSafeInteger(s.expiresAt) ||
        s.notBefore >= s.expiresAt || s.expiresAt - s.notBefore > 300000 || ![s.businessReviewDigest, s.uiPermitDigest].every(x => /^sha256:[a-f0-9]{64}$/u.test(x)))
        return deny();
    for (const p of [s.ledgerRoot, s.businessRuns, s.uiRuns])
        privateDir(p);
    const roots = [s.ledgerRoot, s.businessRuns, s.uiRuns];
    if (roots.some((left, i) => roots.some((right, j) => i !== j && (left === right || right.startsWith(left + sep)))))
        return deny();
    const plan = { reviewDigest: pin, maxCases: 2, maxUnits: 2, cases: [b, u].map(c => ({ id: c.caseId, dependsOn: [], units: 1 })) };
    const binding = { batchId: m.batchId, sourceDigest: pin, mappingDigest: hash([s.businessRuns, s.uiRuns]), assetsDigest: hash([b.assetDigest, u.assetDigest]),
        scriptDigest: hash([b.planDigest, u.planDigest]), executorDigest: hash([s.businessReviewDigest, s.uiPermitDigest]), environmentDigest: hash(m.context),
        browserDigest: hash(m.context.browser), authorizationDigest: hash([a.key.export({ type: 'spki', format: 'pem' }), a.signature]) };
    return { s, m, b, u, binding, plan, pin };
}
/** 先验登记：既有运行不能追认或拼成一次新联合验收。登记本身不派发、不授权采证。 */
export async function registerNativeJointBatch(scope, authority) {
    const { s, b, u, binding, plan } = await prepared(scope, authority);
    if (Date.now() < s.notBefore || Date.now() >= s.expiresAt || !absent(join(s.businessRuns, b.runId)) || !absent(join(s.uiRuns, u.runId)))
        return deny();
    const ledger = await createTableLedger(s.ledgerRoot, binding, plan);
    return { head: (await ledger.read()).head, replayAllowed: false };
}
/** 只允许按清单顺序占用下一个已绑定身份；进程中断保留预留，不自动重试。 */
export async function reserveNativeJointLane(scope, authority, head, lane) {
    const { s, b, u, binding, plan } = await prepared(scope, authority), c = lane === 'business' ? b : u;
    if (Date.now() < s.notBefore || Date.now() >= s.expiresAt || !absent(join(lane === 'business' ? s.businessRuns : s.uiRuns, c.runId)))
        return deny();
    const ledger = await openTableLedger(s.ledgerRoot, binding, plan), snapshot = await ledger.read(head);
    if (snapshot.history.filter(x => x.event.op === 'reserve').length !== (lane === 'business' ? 0 : 1))
        return deny();
    const next = await ledger.reserve(head, c.runId);
    if (next.id !== c.caseId)
        return deny();
    return { head: next.head, caseId: c.caseId, runId: c.runId, replayAllowed: false };
}
/** 仅接受内置人员夹具，原始字节与独立签署目标须一致。旧许可不能扩展到新视口。 */
function personnelView(p) {
    if (p.targetId !== 'synthetic-personnel-search' || (!isJointPersonnelMode(p.mode) &&
        (!['normal', 'fault', 'recovery'].includes(p.mode) || p.viewportId !== 'desktop-1280x720')) ||
        'sha256:' + createHash('sha256').update(reviewedFixtureBytes(p.mode, p.targetId)).digest('hex') !== p.documentDigest)
        return deny();
    return resolveReviewedViewport(p.viewportId, p.targetId, 6);
}
async function businessReceipt(s, o) {
    const m = s.admission, c = m.cases[0];
    if (o.batchId !== m.batchId || o.runId !== c.runId)
        return deny();
    const f = await readSettledPersonnelBusiness(o);
    if (!f)
        return null;
    const { row, permit, receipt: r } = f;
    if (f.reviewDigest !== s.businessReviewDigest || row.output !== s.businessRuns || m.context.application !== 'personnel' ||
        permit.caseId !== c.caseId || permit.caseVersion !== c.caseVersion || row.expected.casePin.digest !== c.assetDigest ||
        permit.planDigest !== c.planDigest || canonicalJson(c.requiredAssertions) !== canonicalJson(r.assertions.map(a => a.id)))
        return deny();
    const scan = scanAssetPath(join(row.output, c.runId)), run = indexAssets(scan).documents.find(x => x.kind === 'TestRun')?.document;
    const entries = scan.entries.map(x => ({ path: x.path, digest: 'sha256:' + createHash('sha256').update(x.bytes).digest('hex') })).sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
    if (hash(entries) !== r.nativeDigest || run?.kind !== 'TestRun' || !run.configurations[0]?.browser?.version)
        return deny();
    const view = personnelView(permit), cfg = run.configurations[0];
    if (run.configurations.length !== 1 || cfg.browser?.name !== 'chromium' || cfg.viewport?.width !== view.width || cfg.viewport.height !== view.height)
        return deny();
    const ctx = { project: m.context.project, application: 'personnel', environment: run.environment.id, buildDigest: permit.documentDigest,
        targetDigest: permit.documentDigest, actorRole: permit.roleId, page: permit.targetId, state: 'directory-ready', browser: 'chromium-' + run.configurations[0].browser.version,
        ...view };
    if (canonicalJson(ctx) !== canonicalJson(m.context) || r.assertions.some(a => Date.parse(a.observedAt) < s.notBefore || Date.parse(a.observedAt) > s.expiresAt))
        return deny();
    return { batchId: m.batchId, context: ctx, lane: 'business', caseId: c.caseId, caseVersion: c.caseVersion, assetDigest: c.assetDigest,
        planDigest: c.planDigest, runId: c.runId, status: r.outcome === 'passed' ? 'Passed' : 'Failed', nativeGate: r.gate === 'passed' ? 'passed' : 'blocked',
        nativeDigest: r.nativeDigest, evidence: [{ id: r.evidenceId, digest: r.evidenceDigest }], assertions: r.assertions.map(a => ({ id: a.id, status: a.passed ? 'Passed' : 'Failed', evidenceId: r.evidenceId, detail: { kind: a.kind, expected: JSON.stringify(a.expected), actual: JSON.stringify(a.actual) } })) };
}
async function receipt(s, c, sources) {
    if (c.lane === 'business')
        return sources.business ? businessReceipt(s, sources.business) : null;
    return sources.ui ? readJointUiNative(s.admission, sources.ui, s.uiRuns, s.uiPermitDigest, s) : null;
}
/** 只能用真实原生回读结算占用的同一 Run；不接收调用方传入的状态、证据或回调。 */
export async function settleNativeJointLane(scope, authority, head, lane, sources) {
    const { s, b, u, binding, plan } = await prepared(scope, authority), c = lane === 'business' ? b : u;
    const ledger = await openTableLedger(s.ledgerRoot, binding, plan), snap = await ledger.read(head);
    const last = snap.history.at(-1)?.event;
    if (last?.op !== 'reserve' || last.id !== c.caseId || last.runId !== c.runId)
        return deny();
    const r = await receipt(s, c, sources);
    if (!r || !['Passed', 'Failed'].includes(r.status))
        return deny();
    const next = await ledger.finish(head, c.caseId, r.status === 'Passed' ? 'passed' : 'failed', { runId: r.runId, runDigest: hash(r), evidenceRefs: r.evidence.map(e => e.id) });
    return { head: next.head, runId: c.runId, status: r.status, replayAllowed: false };
}
/** 每次报告重新检查两侧原始记录。没有完整结算的一侧保留为 Not Run，绝不重放或修改历史门禁。 */
export async function readNativeJointService(scope, authority, head, sources) {
    const { s, m, pin, binding, plan } = await prepared(scope, authority), ledger = await openTableLedger(s.ledgerRoot, binding, plan);
    const snap = await ledger.read(head);
    const lanes = { business: null, ui: null };
    const assessment = await assessNativeJointBatch(m, pin, async (c) => {
        const end = snap.history.map(x => x.event).find(e => e.op === 'finish' && e.id === c.caseId);
        if (end?.op !== 'finish')
            return null;
        const r = await receipt(s, c, sources);
        if (!r || !end.proof || end.proof.runId !== c.runId || end.proof.runDigest !== hash(r) ||
            canonicalJson(end.proof.evidenceRefs) !== canonicalJson(r.evidence.map(e => e.id)) || end.outcome !== (r.status === 'Passed' ? 'passed' : 'failed'))
            return deny();
        lanes[c.lane] = r;
        return r;
    });
    await ledger.read(head);
    return { assessment, ...lanes, source: 'independently-reverified-native-stores', replayAllowed: false, updatedHistoricalGates: false };
}
export async function renderNativeJointService(scope, authority, head, sources, format) {
    return renderNativeJointAssessment((await readNativeJointService(scope, authority, head, sources)).assessment, format);
}
/** 受信宿主唯一的业务派发：服务先注册，独立签名胶囊必须精确匹配联合清单，且只能包含这个子用例。 */
export async function dispatchNativeJointBusiness(scope, authority, head, source, endpoint) {
    const { s, m, b } = await prepared(scope, authority);
    if (source.batchId !== m.batchId || source.runId !== b.runId || source.expectedHead !== null)
        return deny();
    const inspected = await inspectReviewedBatchRecovery(source);
    if (inspected.state !== 'not-accepted-here' || inspected.notice.reviewDigest !== s.businessReviewDigest)
        return deny();
    const payload = parseAssetBytes(loadReviewFile(join(source.directory, 'recovery.json'), 524288), 'capsule.json', 'json');
    if (!payload.ok)
        return deny();
    const value = payload.value;
    const row = value.message.rows[0], permit = value.permits[0]?.message;
    if (hash(value.message) !== s.businessReviewDigest || value.message.rows.length !== 1 || value.permits.length !== 1 || !row || !permit ||
        row.output !== s.businessRuns || row.expected.casePin.id !== b.caseId || row.expected.casePin.version !== b.caseVersion ||
        row.expected.window.expiresAtMs > s.expiresAt || row.expected.casePin.digest !== b.assetDigest || row.expected.planDigest !== b.planDigest || row.expected.runId !== b.runId ||
        canonicalJson(row.expected.assertions.map(a => a.id)) !== canonicalJson(b.requiredAssertions) ||
        permit.targetId !== 'synthetic-personnel-search' || m.context.application !== 'personnel' || permit.targetId !== m.context.page ||
        permit.documentDigest !== m.context.targetDigest || permit.documentDigest !== m.context.buildDigest || permit.roleId !== m.context.actorRole ||
        canonicalJson(personnelView(permit)) !== canonicalJson({ width: m.context.width, height: m.context.height, dpr: m.context.dpr }) ||
        m.context.environment !== 'trusted-synthetic' || m.context.state !== 'directory-ready')
        return deny();
    const ep = parseAssetBytes(loadReviewFile(endpoint, 2048), 'endpoint.json', 'json');
    if (!ep.ok || !ep.value || typeof ep.value !== 'object' || !('socketPath' in ep.value) || ep.value.socketPath !== join(source.directory, 'batch.sock'))
        return deny();
    const reserved = await reserveNativeJointLane(s, authority, head, 'business');
    // 不重试提交；连接不明时保留预留，等待人工对账。端点必须留在私有宿主控制下。
    const accepted = await callReviewedBatchService('submit', endpoint, { socketPath: join(source.directory, 'batch.sock'), batchId: m.batchId });
    return { ...reserved, accepted: accepted.state === 'running', completed: false };
}
/** 调用固定 UI 处理器，不接受 URL、脚本、观察值或可执行回调。 */
export async function dispatchNativeJointUi(scope, authority, head, args) {
    const { s, u, m } = await prepared(scope, authority), [input, sc] = args;
    if (jointUiPermitDigest(args) !== s.uiPermitDigest || sc.runsDirectory !== s.uiRuns || sc.batchId !== m.batchId || sc.runId !== u.runId ||
        sc.buildDigest !== m.context.buildDigest || sc.buildDigest !== input.trusted.targetDigest || Date.parse(sc.notAfter) > s.expiresAt ||
        sc.project !== m.context.project || sc.application !== m.context.application || input.trusted.targetDigest !== m.context.targetDigest ||
        input.trusted.planDigest !== u.planDigest || input.reference.context.render.browser !== m.context.browser ||
        input.reference.context.render.width !== m.context.width || input.reference.context.render.height !== m.context.height ||
        input.reference.context.render.dpr !== m.context.dpr || !absent(join(sc.ledgerDirectory, 'ui-' + sc.runId + '.used')))
        return deny();
    const a = assembleFormalUiArtifacts(input, sc);
    if (a.test.ref.id !== u.caseId || a.test.ref.digest !== u.assetDigest || a.test.ref.version !== u.caseVersion ||
        a.assetsDigest !== sc.assetsDigest || a.plan.targetId !== m.context.page || a.plan.roleId !== m.context.actorRole || a.plan.pageState !== m.context.state ||
        canonicalJson(a.plan.assertions.map(v => v.id)) !== canonicalJson(u.requiredAssertions))
        return deny();
    // 先确认业务已正常结算；浏览器安全准入失败时不得预留、重放或合并旧记录。
    const { binding, plan } = await prepared(s, authority), ledger = await openTableLedger(s.ledgerRoot, binding, plan);
    const prev = (await ledger.read(head)).history.at(-1)?.event;
    if (prev?.op !== 'finish' || prev.id !== m.cases[0]?.caseId)
        return deny();
    let reservedHead;
    const run = await runFormalUiInStoreWithAdmission(...args, async () => {
        reservedHead = (await reserveNativeJointLane(s, authority, head, 'ui')).head;
    }).catch((e) => {
        if (e instanceof FixedPageUnavailable && !reservedHead)
            return null;
        throw e;
    });
    if (!run) {
        await ledger.read(head);
        return { head, state: 'protected-runtime-blocked', replayAllowed: false };
    }
    if (!reservedHead)
        return deny();
    if (run.status !== 'completed')
        return { head: reservedHead, state: 'manual-reconciliation-required', replayAllowed: false };
    const settled = await settleNativeJointLane(s, authority, reservedHead, 'ui', { ui: args });
    return { ...settled, state: 'native-settled' };
}
