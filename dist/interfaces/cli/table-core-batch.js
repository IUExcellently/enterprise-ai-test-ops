import { lstatSync, readFileSync, realpathSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { readXlsx } from '../../adapters/spreadsheet-xlsx/index.js';
import { TABLE_BINDING_PATH } from '../../core/evidence-archive/index.js';
import { rehearseFormalClosure } from '../../adapters/fs-run-store/evidence-archive-closure.js';
import { withTableBatchSession } from '../../adapters/fs-run-store/table-batch-session.js';
import { canonicalJson, createAssetId, indexAssets, parseAssetBytes } from '../../core/assets/index.js';
import { createTableBatch, inspectTableBatch } from '../../core/table-batch/index.js';
import { createTableLedger, openTableLedger } from '../../core/table-batch/ledger.js';
import { projectBatchResults } from '../../core/table-batch-results/index.js';
import { MAX_TABLE_BYTES, readCsv } from '../../core/table-intake/index.js';
import { prepareTableBatch } from '../../core/table-intake/batch.js';
import { MAX_INTAKE_MANIFEST_BYTES, digestTableBytes, parseIntakeManifest, tableCoverage } from '../../core/table-intake/review.js';
import { verifyTableGrant } from '../../adapters/table-authority/local.js';
import { loadReviewFile } from './review-bundle.js';
import { assembleTableCoreRun, runSupervisedTableCore } from './table-core-formal-run.js';
const reject = (reason = 'table-batch-scope-rejected') => { throw Error(reason); };
const hash = (x) => digestTableBytes(Buffer.from(canonicalJson(x)));
const maxMapping = 512 * 1024;
const isList = (v) => Array.isArray(v);
/** 审核签名也固定批次编排与产物规则本身，不能替换实现后复用签名。 */
const batchProtocolDigest = () => hash([
    './table-core-batch.js', '../../core/table-batch/index.js', '../../core/table-batch/ledger.js',
    '../../adapters/fs-run-store/table-batch-session.js', '../../adapters/fs-run-store/evidence-archive-closure.js',
    '../../core/table-batch-results/index.js', '../../core/table-results/xlsx.js', '../../core/table-intake/batch.js',
    '../../adapters/table-authority/local.js', '../../adapters/spreadsheet-xlsx/index.js',
].map(path => [path, digestTableBytes(readFileSync(new URL(path, import.meta.url)))]));
// 预留按照固定 Core 工作器在双视口中可执行的两项动作计量，不是 HTTP 额度。
const caseUnits = 4;
function checkedLimits(input) {
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/u.test(input.batchId) || typeof input.mappingFile !== 'string' ||
        !isList(input.cases) || input.cases.length < 1 || input.cases.length > 24 ||
        !Number.isSafeInteger(input.maxCases) || input.maxCases < 1 || input.maxCases > input.cases.length ||
        !Number.isSafeInteger(input.maxUnits) || input.maxUnits < caseUnits || input.maxUnits > caseUnits * input.cases.length ||
        !Number.isSafeInteger(input.deadlineMs) || input.deadlineMs <= 0 ||
        input.cases.some(x => !Number.isSafeInteger(x.timeoutMs) || x.timeoutMs < 1 || x.timeoutMs > 90000))
        reject();
}
/** 只读审核材料：来自固定单用例 Core 的来源、配置、脚本、资源和门禁绑定。 */
export function prepareSupervisedTableCoreBatch(input) {
    checkedLimits(input);
    const items = input.cases.map(({ input: entry, dependsOn, timeoutMs, excludedExpectedLines = [] }) => {
        const a = assembleTableCoreRun(entry);
        const manifest = parseIntakeManifest(loadReviewFile(entry.manifest, MAX_INTAKE_MANIFEST_BYTES));
        const row = manifest.cases.find(x => x.caseId === entry.caseId) ?? reject();
        const lines = row.original.expected.split(/\r\n|\r|\n/u);
        const required = new Set(row.steps.flatMap(x => x.expectedLines));
        if (manifest.digest !== a.scope.manifestDigest || !isList(excludedExpectedLines) ||
            new Set(excludedExpectedLines).size !== excludedExpectedLines.length ||
            excludedExpectedLines.some(n => !Number.isSafeInteger(n) || n < 1 || !lines[n - 1]?.trim() || required.has(n)))
            return reject();
        return { id: a.scope.caseRef.id, dependsOn: [...dependsOn], units: caseUnits, timeoutMs, excludedExpectedLines: [...excludedExpectedLines],
            executionDigest: a.executionDigest, scope: a.scope };
    });
    const first = items[0] ?? reject();
    if (items.some(x => x.scope.sourceDigest !== first.scope.sourceDigest ||
        x.scope.origin !== first.scope.origin || x.scope.destinationDigest !== first.scope.destinationDigest))
        return reject();
    const sourceFile = input.cases[0]?.input.source ?? reject();
    const sourceBytes = loadReviewFile(sourceFile, MAX_TABLE_BYTES), mapping = loadReviewFile(input.mappingFile, maxMapping);
    const ext = extname(sourceFile).toLowerCase();
    const sheets = ext === '.xlsx' ? readXlsx(sourceBytes, true) : ext === '.csv' ? [readCsv(sourceBytes)] : reject();
    const imported = prepareTableBatch(sourceBytes, mapping, sheets, '2000-01-01T00:00:00.000Z');
    const manifests = imported.entries.filter(x => x.path.startsWith('sheets/')).map(x => parseIntakeManifest(x.bytes));
    const actual = new Map(manifests.flatMap(m => m.cases.map(x => [x.caseId, m.digest])));
    if (digestTableBytes(sourceBytes) !== first.scope.sourceDigest || actual.size !== items.length ||
        items.some(x => actual.get(x.id) !== x.scope.manifestDigest))
        return reject('table-batch-import-drift');
    const material = { kind: 'fixed-core-serial-batch-v1', batchId: input.batchId, protocolDigest: batchProtocolDigest(), mappingDigest: digestTableBytes(mapping),
        manifestDigests: manifests.map(x => x.digest), deadlineMs: input.deadlineMs, maxCases: input.maxCases, maxUnits: input.maxUnits, items };
    const plan = { reviewDigest: hash(material), maxCases: input.maxCases, maxUnits: input.maxUnits,
        cases: items.map(({ id, dependsOn, units }) => ({ id, dependsOn, units })) };
    createTableBatch(plan);
    return { material, plan, sourceDigest: first.scope.sourceDigest };
}
function checkStorage(sessionRoot, roundRoot, dirs) {
    const uid = process.getuid?.();
    const privateDir = (p) => {
        if (uid === undefined || realpathSync.native(p) !== p)
            return reject();
        const s = lstatSync(p);
        if (!s.isDirectory() || s.uid !== uid || (s.mode & 0o077) !== 0)
            return reject();
        return p;
    };
    const all = [sessionRoot, roundRoot, ...dirs].map(privateDir);
    if (all.some((a, i) => all.slice(i + 1).some(b => a === b || a.startsWith(b + sep) || b.startsWith(a + sep))))
        return reject();
}
function bindLedger({ material, sourceDigest }, approval, perCase) {
    return { batchId: material.batchId, sourceDigest, mappingDigest: material.mappingDigest,
        assetsDigest: hash(material.items.map(x => [x.scope.caseRef, x.scope.gateRef])),
        scriptDigest: hash(material.items.map(x => x.scope.planDigest)),
        executorDigest: hash([material.protocolDigest, ...material.items.map(x => x.scope.runnerDigest)]),
        environmentDigest: hash(material.items.map(x => [x.scope.origin, x.scope.fixtureDigests, x.scope.resources])),
        browserDigest: hash(material.items.map(x => [x.scope.configDigest, x.scope.evidencePolicyDigest])),
        authorizationDigest: hash([digestTableBytes(approval), ...material.items.map(x => digestTableBytes(perCase.get(x.id) ?? reject()))]) };
}
const trustAtSigning = (bytes, trust, digest) => {
    const parsed = parseAssetBytes(bytes, 'archived-table-grant.json', 'json');
    if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value))
        return reject();
    const timestamp = parsed.value.approvedAt;
    // 只用于复核历史签字，不延长可执行期限。
    return typeof timestamp === 'string' ? verifyTableGrant(bytes, trust, digest, Date.parse(timestamp)) : reject();
};
function nativeProofScope(root, id, item, caseGrant, batchGrant, deadline) {
    const anchor = parseAssetBytes(loadReviewFile(join(root, TABLE_BINDING_PATH), 2048), TABLE_BINDING_PATH, 'json');
    const raw = anchor.ok ? anchor.value : undefined;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw))
        return reject();
    const envelope = raw;
    if (envelope.runId !== id || envelope.executionDigest !== item.executionDigest || envelope.runnerDigest !== item.scope.runnerDigest ||
        envelope.sourceDigest !== item.scope.sourceDigest || envelope.evidencePolicyDigest !== item.scope.evidencePolicyDigest ||
        envelope.round !== caseGrant.round || caseGrant.round !== batchGrant.round ||
        envelope.fixtureDigest !== item.scope.fixtureDigests[caseGrant.round - 1])
        return reject('table-batch-native-scope-mismatch');
    const scan = scanAssetPath(root);
    const native = indexAssets(scan).documents.find(x => x.kind === 'TestRun')?.document;
    if (native?.kind !== 'TestRun' || native.id !== id || native.environment.baseUrl !== item.scope.origin + '/' ||
        native.plan.length !== 1 || hash(native.plan[0]?.testCase) !== hash(item.scope.caseRef) ||
        !native.baseline?.qualityGatePolicy || hash(native.baseline.qualityGatePolicy) !== hash(item.scope.gateRef))
        return reject();
    const start = Date.parse(native.startedAt);
    if (!Number.isFinite(start) || start < Math.max(Date.parse(caseGrant.approvedAt), Date.parse(batchGrant.approvedAt)) ||
        start >= Math.min(caseGrant.expiresAt, batchGrant.expiresAt, deadline))
        return reject('table-batch-native-window-mismatch');
    return scan;
}
/** 读回同一审批绑定与正式 RunStore；签名字节核对不是重新发放授权，不消耗执行预算。 */
export async function projectSupervisedTableCoreBatch(input, batchRoot, approval, perCase, trust, expectedHead) {
    const request = structuredClone(input), prepared = prepareSupervisedTableCoreBatch(request);
    const { material, plan, sourceDigest } = prepared;
    const binding = bindLedger(prepared, approval, perCase);
    const grant = trustAtSigning(approval, trust, plan.reviewDigest);
    if (grant.expiresAt < material.deadlineMs || perCase.size !== material.items.length)
        return reject();
    const grants = new Map(material.items.map(item => [item.id, trustAtSigning(perCase.get(item.id) ?? reject(), trust, item.executionDigest)]));
    if (new Set([grant.nonce, ...[...grants.values()].map(g => g.nonce)]).size !== grants.size + 1 ||
        [...grants.values()].some(g => g.round !== grant.round))
        return reject();
    const view = await (await openTableLedger(batchRoot, binding, plan)).read(expectedHead);
    const scans = [];
    const known = new Map();
    const reserved = new Map();
    for (const { event } of view.history) {
        if (event.op === 'reserve' && event.runId)
            reserved.set(event.id, event.runId);
        if (event.op !== 'finish' || !event.proof)
            continue;
        const item = request.cases.find(x => x.input.caseId === event.id) ?? reject();
        const base = realpathSync.native(item.input.runsDir);
        const root = join(base, event.proof.runId);
        const proof = rehearseFormalClosure(root);
        if (proof.runId !== event.proof.runId || proof.fingerprint !== event.proof.runDigest ||
            proof.entries.filter(e => e.path.startsWith('evidence/')).map(e => e.path.slice(9, -5)).sort().join() !==
                [...event.proof.evidenceRefs].sort().join())
            return reject('table-batch-native-proof-mismatch');
        const scope = material.items.find(x => x.id === event.id) ?? reject();
        scans.push(nativeProofScope(root, proof.runId, scope, grants.get(event.id) ?? reject(), grant, material.deadlineMs));
        known.set(event.id, event.proof.runId);
    }
    const manifests = new Map();
    for (const x of request.cases) {
        const b = loadReviewFile(x.input.manifest, MAX_INTAKE_MANIFEST_BYTES), d = digestTableBytes(b);
        if (!material.items.some(v => v.id === x.input.caseId && v.scope.manifestDigest === d))
            return reject();
        manifests.set(d, b);
    }
    const states = inspectTableBatch(plan, view.checkpoint).map(r => ({ ...r, reservedRunId: reserved.get(r.id) ?? null }));
    const stateMap = new Map(states.map(x => [x.id, x.state]));
    const result = projectBatchResults({ batchId: binding.batchId, sourceSha256: sourceDigest.slice(7),
        safety: states.some(x => x.state === 'safety-stop') ? 'stopped' :
            states.some(x => ['running', 'indeterminate'].includes(x.state)) ? 'unknown' : 'clear',
        manifestDigests: material.manifestDigests, cases: material.items.map(it => {
            const runId = known.get(it.id) ?? null;
            const state = stateMap.get(it.id);
            const unstarted = state === 'dependency-blocked' || state === 'budget-blocked' || state === 'stopped' || state === 'pending' ? state : 'indeterminate';
            return { caseId: it.id, configurations: ['desktop', 'mobile'], runId, excludedExpectedLines: it.excludedExpectedLines,
                ...(runId === null ? { unstarted } : {}) };
        }) }, material.manifestDigests.map(x => manifests.get(x) ?? reject()), scans);
    const reasons = states.filter(x => x.state !== 'passed').map(x => x.id + ':' + x.state);
    return { ...result, head: view.head, states, gate: reasons.length ? 'blocked' : result.gate,
        reasons: [...new Set([...result.reasons, ...reasons])].sort() };
}
/**
 * 受信本机批次接线。正式子 Run 仅由现有 Playwright Core、逐项授权与严格采证生成。
 * 不由通用 CLI 导入：使用任意宿主、公钥、夹具或延长授权均须先完成独立受信接入。
 */
export async function superviseTableCoreBatch(input, batchRoot, host, mode, signal) {
    if (mode !== 'create' && mode !== 'resume')
        return reject();
    // 冻结调用方的普通材料，在每项预留前及运行时重新核验实际文件。
    const request = structuredClone(input);
    const approval = Buffer.from(host.batchApproval);
    const roundLedgerRoot = host.roundLedgerRoot;
    const prepared = prepareSupervisedTableCoreBatch(request);
    const { material, plan } = prepared;
    checkStorage(batchRoot, roundLedgerRoot, [...new Set(request.cases.flatMap(x => [realpathSync.native(x.input.assets), realpathSync.native(x.input.runsDir)]))]);
    const batchGrant = () => verifyTableGrant(approval, host.trust, plan.reviewDigest, Date.now());
    const grant = batchGrant();
    const perCase = new Map([...host.caseApprovals].map(([key, value]) => [key, Buffer.from(value)]));
    if (perCase.size !== material.items.length || material.items.some(x => !perCase.has(x.id)))
        return reject();
    // 独立防重放标记不能在同一批次重复使用；不因更换签名字节而生成新执行预算。
    const checked = new Set();
    if (mode === 'create')
        for (const item of material.items) {
            const approved = verifyTableGrant(perCase.get(item.id) ?? reject(), host.trust, item.executionDigest, Date.now());
            if (approved.round !== grant.round || checked.has(approved.nonce) || approved.nonce === grant.nonce)
                return reject();
            checked.add(approved.nonce);
        }
    if (material.deadlineMs > grant.expiresAt || material.deadlineMs <= Date.now() || signal?.aborted)
        return reject('table-batch-approval-expired');
    const binding = bindLedger(prepared, approval, perCase);
    return withTableBatchSession(batchRoot, material.batchId, async () => {
        const ledger = await (mode === 'create' ? createTableLedger : openTableLedger)(batchRoot, binding, plan);
        let view = await ledger.read();
        const slot = () => inspectTableBatch(plan, view.checkpoint);
        if (view.checkpoint.entries.at(-1)?.outcome === 'running')
            view = await ledger.recover(view.head);
        // 文件漂移、过期和取消均在发起下一个副作用前阻断；读取账本不产生或恢复授权。
        let stopReason = null;
        while (!signal?.aborted) {
            try {
                batchGrant();
            }
            catch {
                stopReason = 'authorization-expired';
                break;
            }
            if (Date.now() >= material.deadlineMs) {
                stopReason = 'deadline-expired';
                break;
            }
            const states = new Map(slot().map(x => [x.id, x.state]));
            const next = material.items.find(x => states.get(x.id) === 'pending' &&
                x.dependsOn.every(id => states.get(id) === 'passed'));
            if (!next || view.checkpoint.entries.some(e => e.outcome === 'safety-stop' || e.outcome === 'indeterminate'))
                break;
            const entry = request.cases.find(x => x.input.caseId === next.id) ?? reject();
            let current;
            try {
                current = assembleTableCoreRun(entry.input);
                if (current.executionDigest !== next.executionDigest ||
                    digestTableBytes(loadReviewFile(request.mappingFile, maxMapping)) !== material.mappingDigest)
                    return reject('table-batch-import-drift');
            }
            catch {
                stopReason = 'material-changed';
                break;
            }
            const caseGrant = () => verifyTableGrant(perCase.get(next.id) ?? reject(), host.trust, next.executionDigest, Date.now());
            let scopeGrant;
            try {
                scopeGrant = caseGrant();
            }
            catch {
                stopReason = 'case-authorization-unavailable';
                break;
            }
            const now = Date.now();
            if (scopeGrant.expiresAt <= now || material.deadlineMs <= now || signal?.aborted) {
                stopReason = 'case-authorization-unavailable';
                break;
            }
            const timer = AbortSignal.timeout(Math.max(1, Math.min(next.timeoutMs, material.deadlineMs - now, scopeGrant.expiresAt - now)));
            const effective = signal ? AbortSignal.any([timer, signal]) : timer;
            const runId = createAssetId('TestRun');
            const reserved = await ledger.reserve(view.head, runId);
            view = reserved;
            if (reserved.id !== next.id)
                return reject('table-batch-reservation-mismatch');
            let result;
            try {
                result = await runSupervisedTableCore(entry.input, {
                    acquire: (_scope, digest) => {
                        if (effective.aborted || digest !== next.executionDigest || Date.now() >= material.deadlineMs)
                            return Promise.resolve(null);
                        batchGrant();
                        if (digestTableBytes(loadReviewFile(request.mappingFile, maxMapping)) !== material.mappingDigest)
                            return Promise.resolve(null);
                        const latest = caseGrant();
                        return Promise.resolve({ executionDigest: digest, nonce: latest.nonce, round: latest.round,
                            ledgerDir: roundLedgerRoot, expiresAt: Math.min(latest.expiresAt, material.deadlineMs),
                            assetReview: { reviewerId: latest.reviewerId, approvedAt: latest.approvedAt } });
                    },
                    launchBrowser: host.core.launchBrowser, openViewport: host.core.openViewport,
                }, effective, runId);
            }
            catch {
                view = await ledger.recover(view.head);
                stopReason = 'execution-unconfirmed';
                break;
            }
            if (result.runId !== runId || result.dir !== join(current.runs, runId))
                return reject();
            let proof, scan;
            try {
                const closure = rehearseFormalClosure(result.dir);
                if (!result.assessment.valid || closure.runId !== runId)
                    return reject();
                scan = nativeProofScope(result.dir, runId, next, scopeGrant, grant, material.deadlineMs);
                proof = { runId, runDigest: closure.fingerprint, evidenceRefs: [...new Set(result.assessment.rows.flatMap(row => row.evidence.map(e => e.id)))] };
            }
            catch {
                view = await ledger.recover(view.head);
                stopReason = 'native-proof-unconfirmed';
                break;
            }
            const assessment = result.assessment;
            if (!assessment.valid)
                return reject();
            const check = (id) => assessment.gate.checks.some(x => x.id === id && x.outcome === 'pass');
            const executions = indexAssets(scan).documents.filter(x => x.document.kind === 'ExecutionRecord').map(x => x.document);
            const admissible = assessment.run.state === 'completed' && assessment.rows.length === 2 && assessment.rows.every(r => {
                const entry = executions.find(x => x.id === r.executionId);
                const coverage = tableCoverage(current.expected, entry?.kind === 'ExecutionRecord' ? entry : undefined);
                return r.caseId === next.id && ['Passed', 'Failed'].includes(r.status) && coverage.duplicate === 0 && coverage.missing === 0 && coverage.foreign === 0 &&
                    (r.status === 'Failed' ? coverage.failed > 0 : coverage.passed === coverage.required);
            }) && ['run:completed', 'run:records', 'run:approval', 'run:table-core-policy-binding', 'run:table-evidence'].every(check);
            const gate = current.gate.doc;
            // 只有已证明的纯业务失败可继续；缺证据、未知缺陷台账或任何额外门禁异常都停。
            const ordinaryRules = new Set(['run:table-required-assertions', 'run:critical',
                ...(gate.kind === 'QualityGatePolicy' ? gate.rules.filter(rule => rule.type === 'cases-passed' ||
                    rule.type === 'status-limit' && rule.params.status === 'Failed').map(rule => rule.id) : [])]);
            const onlyBusiness = assessment.gate.checks.every(row => row.outcome === 'pass' || row.outcome === 'fail' && (row.level === 'warning' || ordinaryRules.has(row.id)));
            const outcome = !admissible ? 'safety-stop' : assessment.rows.some(r => r.status === 'Failed') ? (onlyBusiness ? 'failed' : 'safety-stop') :
                assessment.gate.outcome === 'passed' ? 'passed' : 'safety-stop';
            view = await ledger.finish(view.head, next.id, outcome, proof);
        }
        return { binding, head: view.head, checkpoint: view.checkpoint, history: view.history, states: slot(), stopReason: stopReason ??
                (signal?.aborted ? 'cancelled' : null) };
    });
}
