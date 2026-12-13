import { verify } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assess } from '../../core/assessment/model.js';
import { withTableBatchSession } from '../../adapters/fs-run-store/table-batch-session.js';
import { prepareSyntheticDispatchPermit } from '../../adapters/playwright/reviewed-dispatch.js';
import { canonicalJson, indexAssets, isValidAssetId, parseAssetBytes } from '../../core/assets/index.js';
import { explicitScopePublicTrust } from '../../core/project-scope-review/detached.js';
import { assertLiveIndependentDispatchApproval } from '../../core/project-scope-review/stage-e-approval.js';
import { createTableBatch, inspectTableBatch } from '../../core/table-batch/index.js';
import { createTableLedger, openTableLedger } from '../../core/table-batch/ledger.js';
import { digestTableBytes } from '../../core/table-intake/review.js';
import { assembleReviewedDispatchRun, runReviewedDispatchInStore } from './reviewed-dispatch-run.js';
import { encodeReviewedBatchReport, validateReviewedBatchReport } from '../../core/table-batch-results/reviewed-dispatch-report.js';
import { readReviewedDispatchClosure } from './reviewed-dispatch-closure.js';
const deny = (s) => { throw Error('reviewed-dispatch-batch-' + s); };
const hash = (x) => digestTableBytes(Buffer.from(canonicalJson(x)));
const okId = (s) => typeof s === 'string' && /^[a-z0-9][a-z0-9_-]{0,95}$/u.test(s);
function privateRoot(p) {
    const uid = process.getuid?.(), st = lstatSync(p);
    if (uid === undefined || realpathSync.native(p) !== p || !st.isDirectory() || st.uid !== uid || (st.mode & 0o077))
        deny('directory');
}
function attest(bytes, signature, trust) {
    const { key } = explicitScopePublicTrust(trust);
    const sig = Buffer.from(signature, 'base64url');
    if (sig.length !== 64 || sig.toString('base64url') !== signature || !verify(null, bytes, key, sig))
        deny('signature');
}
/** 批次不复用旧的工程登记签名。签署精确预算、依赖、原生 Run ID 与独立逐项运行许可。 */
export function prepareReviewedDispatchBatch(batch, root, trust, now = Date.now()) {
    privateRoot(root);
    if (!okId(batch.batchId) || !okId(trust.reviewerId) || !Array.isArray(batch.entries) || !batch.entries.length || batch.entries.length > 16 ||
        !Number.isSafeInteger(batch.maxCases) || batch.maxCases < 1 || batch.maxCases > batch.entries.length ||
        !Number.isSafeInteger(batch.maxUnits) || batch.maxUnits < 1 || batch.maxUnits > 128 * batch.entries.length ||
        !Number.isSafeInteger(batch.deadlineMs) || batch.deadlineMs <= now || batch.deadlineMs - now > 900000)
        deny('scope');
    const seen = new Set(), approvals = new Set();
    const rows = batch.entries.map((entry) => {
        const { input, runtime } = entry;
        const { spec, approval, planBytes, window } = runtime;
        const a = assembleReviewedDispatchRun(input, runtime);
        privateRoot(spec.ledgerDirectory);
        if ([a.runs, a.assets, spec.ledgerDirectory].some(p => p === root || p.startsWith(root + sep) || root.startsWith(p + sep)) ||
            a.contextDigest !== spec.contextDigest || a.evidencePolicyDigest !== spec.evidencePolicyDigest || !Array.isArray(entry.dependsOn) ||
            seen.has(spec.runId) || approvals.has(approval.approvalDigest) || window.expiresAtMs > batch.deadlineMs)
            deny('binding');
        seen.add(spec.runId);
        approvals.add(approval.approvalDigest);
        const who = assertLiveIndependentDispatchApproval(approval, trust, now);
        const permit = prepareSyntheticDispatchPermit(approval, planBytes, spec, runtime.trust, window, now);
        if (permit.message.reviewerId === who.reviewerId || permit.message.reviewerKeyDigest === who.reviewerKeyDigest)
            deny('independence');
        attest(Buffer.from(permit.signingBytesBase64, 'base64'), runtime.signature, runtime.trust);
        const expected = { runId: spec.runId, casePin: a.test.pin, gatePin: a.gate.pin, window: { issuedAtMs: window.issuedAtMs, expiresAtMs: Math.min(window.expiresAtMs, batch.deadlineMs) }, planDigest: approval.planDigest, executorDigest: approval.executorDigest,
            stageEApprovalDigest: approval.approvalDigest, contextDigest: a.contextDigest, assertions: a.plan.assertions };
        const parsed = parseAssetBytes(a.planBytes, 'approved-plan.json', 'json');
        const raw = parsed.ok ? parsed.value : undefined;
        if (!raw || !Array.isArray(raw.operations) || !raw.operations.length)
            return deny('units');
        const units = raw.operations.length + a.plan.assertions.length;
        if (units > 128)
            return deny('units');
        return { id: a.test.pin.id, dependsOn: [...entry.dependsOn], units, expected,
            permitDigest: hash({ message: permit.message, signature: runtime.signature }), policy: a.evidencePolicyDigest, gatePin: a.gate.pin,
            output: a.runs, ledger: spec.ledgerDirectory, mode: spec.mode };
    });
    const omitted = batch.excluded ?? [], uniqueCases = new Set(rows.map(r => r.id));
    if (!Array.isArray(omitted) || omitted.length + rows.length > 16)
        return deny('excluded-scope');
    const excluded = omitted.map((ref) => {
        if (!ref || Object.keys(ref).sort().join(',') !== 'digest,id,version' || !isValidAssetId('TestCase', ref.id) ||
            !Number.isSafeInteger(ref.version) || ref.version < 1 || ref.version > 1e8 || !/^sha256:[a-f0-9]{64}$/u.test(ref.digest) || uniqueCases.has(ref.id))
            return deny('excluded-scope');
        uniqueCases.add(ref.id);
        return { id: ref.id, version: ref.version, digest: ref.digest };
    });
    if (batch.maxUnits > rows.reduce((n, r) => n + r.units, 0))
        deny('units');
    const message = { purpose: 'owned-reviewed-serial-batch-v1', batchId: batch.batchId, root, reviewerId: trust.reviewerId,
        keyDigest: digestTableBytes(explicitScopePublicTrust(trust).key.export({ format: 'der', type: 'spki' })),
        deadlineMs: batch.deadlineMs, maxCases: batch.maxCases, maxUnits: batch.maxUnits, rows, ...(excluded.length ? { excluded } : {}) };
    const plan = { reviewDigest: hash(message), maxCases: batch.maxCases, maxUnits: batch.maxUnits,
        cases: rows.map(({ id, dependsOn, units }) => ({ id, dependsOn, units })) };
    createTableBatch(plan);
    return { message, plan, signingBytesBase64: Buffer.from(canonicalJson(message)).toString('base64') };
}
export function reviewedBatchLedgerBinding(request, signature, { message, plan }) {
    const rows = message.rows;
    return { batchId: request.batchId, sourceDigest: hash(rows.map(r => r.expected.casePin)), mappingDigest: plan.reviewDigest,
        assetsDigest: hash(rows.map(r => [r.expected.casePin, r.gatePin])), scriptDigest: hash(rows.map(r => r.expected.planDigest)),
        executorDigest: hash(rows.map(r => r.expected.executorDigest)), environmentDigest: hash(rows.map(r => [r.output, r.mode, r.ledger])),
        browserDigest: hash(rows.map(r => r.policy)), authorizationDigest: hash([signature, ...rows.map(r => r.permitDigest)]) };
}
/** 仅供受信本机合成宿主调用。先持久化预留，再让单用例执行器自行验签/消费；恢复不补发任何在途动作。 */
export async function superviseReviewedDispatchBatch(batch, root, signature, trust, mode, expectedHead) {
    if (mode !== 'create' && mode !== 'resume' || mode === 'resume' && !expectedHead || mode === 'create' && expectedHead !== undefined)
        deny('head-required');
    const request = { ...batch, ...(batch.excluded ? { excluded: batch.excluded.map(x => ({ ...x })) } : {}), entries: batch.entries.map(e => ({ ...e, input: { ...e.input }, dependsOn: [...e.dependsOn], runtime: { ...e.runtime,
                spec: { ...e.runtime.spec }, window: { ...e.runtime.window }, trust: { ...e.runtime.trust }, planBytes: Buffer.from(e.runtime.planBytes) } })) };
    trust = { ...trust };
    const { message, plan, signingBytesBase64 } = prepareReviewedDispatchBatch(request, root, trust);
    attest(Buffer.from(signingBytesBase64, 'base64'), signature, trust);
    const rows = message.rows;
    const binding = reviewedBatchLedgerBinding(request, signature, { message, plan });
    return withTableBatchSession(root, binding.batchId, async () => {
        const ledger = await (mode === 'create' ? createTableLedger : openTableLedger)(root, binding, plan);
        let view = await ledger.read(expectedHead);
        if (view.interruption === 'running')
            view = await ledger.recover(view.head);
        const verifyHistory = () => {
            const verified = new Map();
            for (const { event } of view.history) {
                if (event.op !== 'finish' || !event.proof)
                    continue;
                const row = rows.find(r => r.id === event.id) ?? deny('missing-case');
                const receipt = readReviewedDispatchClosure(row.output, row.expected);
                if (receipt.runId !== event.proof.runId || hash(receipt) !== event.proof.runDigest || receipt.outcome !== event.outcome ||
                    canonicalJson(event.proof.evidenceRefs) !== canonicalJson([receipt.evidenceId]))
                    deny('prior-receipt-changed');
                verified.set(row.id, receipt);
            }
            return verified;
        };
        verifyHistory();
        while (!view.interruption) {
            const states = new Map(inspectTableBatch(plan, view.checkpoint).map(s => [s.id, s.state]));
            const i = rows.findIndex(r => states.get(r.id) === 'pending' && r.dependsOn.every(id => states.get(id) === 'passed'));
            if (i < 0)
                break;
            const row = rows[i], entry = request.entries[i];
            if (Date.now() >= Math.min(entry.runtime.window.expiresAtMs, message.deadlineMs))
                break;
            const reserved = await ledger.reserve(view.head, row.expected.runId);
            if (!reserved.id)
                break;
            if (reserved.id !== row.id)
                deny('reservation-mismatch');
            let receipt;
            try {
                const result = await runReviewedDispatchInStore(entry.input, entry.runtime);
                if (result.runId !== row.expected.runId)
                    deny('wrong-run');
                receipt = readReviewedDispatchClosure(row.output, row.expected);
            }
            catch {
                // 不能以记录缺失推断未执行。原生 ID 已保留用于人工对账。
                view = await ledger.recover(reserved.head);
                break;
            }
            // 发布账本失败不能当作执行异常重试；保留现场供下一次严格回读。
            view = await ledger.finish(reserved.head, row.id, receipt.outcome, { runId: receipt.runId, runDigest: hash(receipt), evidenceRefs: [receipt.evidenceId] });
        }
        const verified = verifyHistory(), reserved = new Map(view.history.flatMap(({ event }) => event.op === 'reserve' ? [[event.id, event.runId]] : []));
        const gate = view.rows.every(r => r.state === 'passed') ? 'passed' : 'blocked';
        const cases = view.rows.map((r, i) => {
            const row = rows[i] ?? deny('missing-case');
            const base = { caseId: r.id, caseVersion: row.expected.casePin.version, planDigest: row.expected.planDigest,
                reservedRunId: reserved.get(r.id) ?? null, reason: r.state };
            const receipt = verified.get(r.id);
            if (!receipt)
                return { ...base, status: r.state === 'dependency-blocked' || r.state === 'budget-blocked' || r.state === 'safety-stop' || r.state === 'stopped' ?
                        'Blocked' : r.state === 'indeterminate' || r.state === 'running' ? 'Error' : 'Not Run', runId: null, caseGate: null, evidenceId: null,
                    evidenceDigest: null, candidateIds: [], browser: null, viewport: null, assertions: [] };
            const scan = scanAssetPath(join(row.output, receipt.runId)), native = assess(scan);
            const manifest = indexAssets(scan).documents.find(x => x.kind === 'TestRun')?.document;
            const nativeDigest = hash(scan.entries.map(entry => ({ path: entry.path, digest: digestTableBytes(entry.bytes) }))
                .sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
            if (!native.valid || nativeDigest !== receipt.nativeDigest || manifest?.kind !== 'TestRun')
                return deny('report-native-changed');
            const cfg = manifest.configurations[0];
            if (!cfg?.browser?.version || !cfg.viewport)
                return deny('report-browser-missing');
            const merge = request.entries[i]?.input.merge ?? deny('report-case-missing');
            const title = (stepId) => {
                const action = merge.caseDraft.steps.find(s => s.id === stepId)?.action;
                if (typeof action !== 'string' || !action)
                    return deny('report-step-missing');
                return action;
            };
            return { ...base, status: receipt.outcome === 'passed' ? 'Passed' : 'Failed', runId: receipt.runId, caseGate: receipt.gate,
                evidenceId: receipt.evidenceId, evidenceDigest: receipt.evidenceDigest, candidateIds: native.candidates.map(c => c.id),
                browser: cfg.browser.name + ' ' + cfg.browser.version, viewport: cfg.viewport.width + '×' + cfg.viewport.height + ' CSS',
                assertions: receipt.assertions.map(q => ({ id: q.id, stepId: q.stepId, kind: q.kind, expected: q.expected, actual: q.actual,
                    passed: q.passed, observedAt: q.observedAt, step: title(q.stepId),
                    expectations: merge.bindings.filter(b => b.stepId === q.stepId).map(b => b.expectationId + '@' + b.revision).join('；') })) };
        });
        const report = validateReviewedBatchReport({ version: 1, kind: 'reviewed-synthetic-batch-report', batchId: binding.batchId,
            ledgerHead: view.head, gate, budget: view.budget, cases: [...cases, ...(message.excluded ?? []).map(pin => ({
                    caseId: pin.id, caseVersion: pin.version, assetDigest: pin.digest, planDigest: null, status: 'Skipped', reason: 'explicit-excluded',
                    reservedRunId: null, runId: null, caseGate: null, evidenceId: null, evidenceDigest: null, candidateIds: [], browser: null, viewport: null, assertions: [],
                }))] });
        return { head: view.head, rows: view.rows, history: view.history, budget: view.budget, interruption: view.interruption,
            gate, report, reportDigest: encodeReviewedBatchReport(report).digest, productionTrustEstablished: false };
    });
}
