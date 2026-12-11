import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { extname, join, sep } from 'node:path';
import { arch, platform, release, tmpdir } from 'node:os';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { RunStore } from '../../adapters/fs-run-store/store.js';
import { strictStageHasUnexpected } from '../../adapters/fs-run-store/strict-stage.js';
import { checkRunSpace } from '../../adapters/fs-run-store/volume-space.js';
import { reserveWebRoundConsumption } from '../../adapters/fs-run-store/web-round-consumption.js';
import { observeTableCore } from '../../adapters/playwright/table-core-observer.js';
import { createAssetId, indexAssets, canonicalJson, isValidAssetId } from '../../core/assets/index.js';
import { assess } from '../../core/assessment/model.js';
import { isWebFailurePng } from '../../core/run/web-evidence-policy.js';
import { isTableObservation, TABLE_FAILURE, TABLE_OBSERVATION } from '../../core/run/table-evidence.js';
import { createStrictEvidence, strictEvidenceDigest } from '../../core/strict-evidence/index.js';
import { convertRun } from '../../core/run/index.js';
import { MAX_INTAKE_MANIFEST_BYTES, digestTableBytes, getTableReviewLink, parseIntakeManifest, TABLE_ASSERTION, TABLE_CONFIG, TABLE_REVIEW, validateTableCase } from '../../core/table-intake/review.js';
import { MAX_TABLE_BYTES } from '../../core/table-intake/index.js';
import { loadReviewFile } from './review-bundle.js';
const requireDigest = /^sha256:[0-9a-f]{64}$/u;
const deny = () => { throw Error('table-core-preflight'); };
function runnerDigest() {
    const h = createHash('sha256').update('ai-testops:table-core-runner:v1\0');
    for (const leaf of [
        'interfaces/cli/table-core-formal-run.js', 'adapters/playwright/table-core-observer.js',
        'adapters/fs-run-store/strict-stage.js', 'adapters/fs-run-store/store.js', 'adapters/fs-run-store/web-round-consumption.js',
        'core/strict-evidence/index.js', 'core/evidence-budget/index.js', 'core/run/table-evidence.js', 'core/run/web-evidence-policy.js',
        'core/run/convert.js', 'core/assessment/model.js', 'core/assessment/rules.js', 'core/table-intake/review.js',
        'core/assets/generated/schemas.js',
    ]) {
        const b = readFileSync(new URL('../../' + leaf, import.meta.url));
        h.update(leaf + '\0' + b.length + '\0').update(b);
    }
    return 'sha256:' + h.digest('hex');
}
const slotMatrix = [
    { id: 'desktop', width: 1440, height: 900, touch: false },
    { id: 'mobile', width: 390, height: 844, touch: true },
];
const steps = [
    { id: 'step-1', action: '打开示例目录', expected: '目录可见', assertion: 'table-step-1-line-1' },
    { id: 'step-2', action: '选中北风助手', expected: '输入框显示北风助手', assertion: 'table-step-2-line-2' },
];
const planEntry = 'table-core-plan.json', configEntry = 'table-core-config.json';
const encode = (v) => Buffer.from(canonicalJson(v) + '\n');
const planBytes = () => encode({ version: 1, fixture: 'vue-market-fixed-selection', steps, forbidden: ['send', 'dispatch', 'task'] });
const configBytes = () => encode({ version: 1, browser: 'chrome', headless: true, slots: slotMatrix, evidence: strictEvidenceDigest('table-core'), timeoutMs: 90000 });
const sameKeys = (v, keys) => typeof v === 'object' && v !== null &&
    Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
/** 只读核验来源并生成新的审核链接；不继承旧 Playwright Test 的执行批准。 */
export function assembleTableCoreRun(input) {
    const assets = realpathSync(input.assets), runs = realpathSync(input.runsDir);
    if (!statSync(runs).isDirectory() || runs === assets || runs.startsWith(assets + sep) || assets.startsWith(runs + sep))
        return deny();
    const target = new URL(input.target);
    if (target.href !== input.target || target.protocol !== 'http:' || target.hostname !== '127.0.0.1' || !target.port ||
        target.pathname !== '/' || target.username || target.password || target.search || target.hash)
        return deny();
    if (input.fixtureDigests.length !== 3 || input.fixtureDigests.some(v => !requireDigest.test(v)))
        return deny();
    const resources = input.allowedAssets.map(a => ({ ...a })).sort((a, b) => a.path.localeCompare(b.path, 'en'));
    if (resources.length < 2 || resources.length > 12 || new Set(resources.map(r => r.path)).size !== resources.length ||
        !resources.some(v => v.path === '/') || resources.some(v => !sameKeys(v, ['path', 'sha256']) ||
        !/^\/(?:assets\/[A-Za-z0-9_-]+\.(?:js|css))?$/u.test(v.path) || !/^[a-f0-9]{64}$/u.test(v.sha256)))
        return deny();
    const mbytes = loadReviewFile(input.manifest, MAX_INTAKE_MANIFEST_BYTES);
    const manifest = parseIntakeManifest(mbytes);
    if (digestTableBytes(loadReviewFile(input.source, MAX_TABLE_BYTES)) !== 'sha256:' + manifest.source.sha256)
        return deny();
    const row = manifest.cases.find(x => x.caseId === input.caseId);
    if (!row || manifest.scope.stopCondition !== steps[1].expected || row.steps.slice(2).some(s => s.scope !== 'out-of-scope'))
        return deny();
    const scan = scanAssetPath(assets), i = indexAssets(scan);
    if (scan.mode !== 'collection' || !i.report.ok)
        return deny();
    const snapshot = (kind, id) => {
        const entries = i.documents.filter(d => d.kind === kind && d.document.id === id);
        const d = entries[0];
        if (entries.length !== 1 || !d || !('version' in d.document) || !d.digest)
            return deny();
        const file = join(assets, d.file);
        if (realpathSync(file) !== file)
            return deny();
        const entry = scan.entries.find(x => x.path === d.file);
        if (!entry || !loadReviewFile(file, 1024 * 1024).equals(entry.bytes))
            return deny();
        return { doc: d.document, pin: { id, version: d.document.version, digest: d.digest },
            file, bytes: Buffer.from(entry.bytes), name: id + '@' + d.document.version + extname(file) };
    };
    const testcase = snapshot('TestCase', input.caseId), gate = snapshot('QualityGatePolicy', input.gateId);
    const doc = testcase.doc;
    if (doc.kind !== 'TestCase' || doc.testType !== 'ui' || doc.covers.length || doc.origin.importedFrom?.system !== 'local-table')
        return deny();
    const expected = validateTableCase(doc, row);
    if (expected.length !== steps.length || steps.some((x, j) => expected[j] !== x.assertion ||
        doc.steps[j]?.action !== x.action || doc.steps[j]?.expected !== x.expected || doc.steps[j]?.id !== x.id))
        return deny();
    const plan = planBytes(), config = configBytes(), planDigest = digestTableBytes(plan), configDigest = digestTableBytes(config);
    const links = [{ system: TABLE_REVIEW, key: manifest.digest + '/' + planDigest.slice(7) },
        { system: TABLE_CONFIG, key: configDigest }, ...expected.map(key => ({ system: TABLE_ASSERTION, key }))];
    const scope = { version: 1, origin: target.origin, caseRef: testcase.pin, gateRef: gate.pin, sourceDigest: 'sha256:' + manifest.source.sha256,
        manifestDigest: manifest.digest, planDigest, configDigest, runnerDigest: runnerDigest(), evidencePolicyDigest: strictEvidenceDigest('table-core'),
        destinationDigest: digestTableBytes(Buffer.from(runs)), fixtureDigests: [...input.fixtureDigests], resources };
    const executionDigest = digestTableBytes(encode(scope));
    return { assets, runs, scope, executionDigest, links, plan, config, testcase, gate, expected };
}
/** 仅可信编排调用；不会调度浏览器用户脚本，且不开放为普通 CLI。 */
export async function runSupervisedTableCore(input, authority, cancellation, reservedRunId) {
    const a = assembleTableCoreRun(input);
    const doc = a.testcase.doc;
    if (doc.kind !== 'TestCase' || doc.automation?.status !== 'automated' || doc.automation.entry !== planEntry ||
        a.gate.doc.kind !== 'QualityGatePolicy')
        return deny();
    const binding = getTableReviewLink(doc);
    if (!binding || binding.manifestDigest !== a.scope.manifestDigest || binding.configDigest !== a.scope.configDigest ||
        binding.scriptDigest !== a.scope.planDigest || binding.requiredAssertions.length !== a.expected.length ||
        a.expected.some(k => !binding.requiredAssertions.includes(k)))
        return deny();
    const g = await authority.acquire(a.scope, a.executionDigest);
    if (!g || g.executionDigest !== a.executionDigest || !/^[a-z0-9]{20,48}$/u.test(g.nonce) || ![1, 2, 3].includes(g.round) ||
        !Number.isSafeInteger(g.expiresAt) || g.expiresAt <= Date.now() || cancellation?.aborted || checkRunSpace(tmpdir(), a.runs))
        return deny();
    const approval = g.assetReview;
    const validHuman = (v) => v.review.status === 'approved' && v.review.approval?.by.type === 'human';
    if (approval ? (!/^[a-z0-9][a-z0-9_.-]{0,63}$/u.test(approval.reviewerId) ||
        !Number.isFinite(Date.parse(approval.approvedAt)) || Date.parse(approval.approvedAt) > Date.now()) :
        !validHuman(doc) || !validHuman(a.gate.doc))
        return deny();
    const led = realpathSync(g.ledgerDir), fixtureDigest = a.scope.fixtureDigests[g.round - 1];
    if (!fixtureDigest || [a.assets, a.runs].some(r => led === r || led.startsWith(r + sep)))
        return deny();
    const unchanged = () => assembleTableCoreRun(input).executionDigest === a.executionDigest;
    if (!unchanged())
        return deny();
    const id = reservedRunId ?? createAssetId('TestRun');
    if (!isValidAssetId('TestRun', id))
        return deny();
    reserveWebRoundConsumption(led, g.nonce + '-r' + g.round, a.executionDigest);
    const store = RunStore.create(a.runs, id), start = new Date().toISOString();
    const stage = join(store.dir, '.work'), stageFile = id + '.json', actor = { type: 'program', id: 'ai-testops' };
    const configurations = slotMatrix.map(v => ({ id: v.id, os: { name: platform(), version: release() + ' ' + arch() }, viewport: { width: v.width, height: v.height },
        ...(v.touch ? { device: { name: 'mobile', category: 'mobile', emulated: true } } : {}) }));
    const envelope = encode({ version: 1, runId: id, executionDigest: a.executionDigest, fixtureDigest, round: g.round, evidencePolicyDigest: a.scope.evidencePolicyDigest,
        runnerDigest: a.scope.runnerDigest, sourceDigest: a.scope.sourceDigest });
    const record = { schemaVersion: 1, kind: 'TestRun', id, title: '受监督表格 Core 执行', purpose: 'formal', state: 'running', createdAt: start, startedAt: start,
        recordedBy: actor, trigger: { type: 'manual', by: actor }, environment: { id: 'local', baseUrl: a.scope.origin + '/' },
        configurations: [configurations[0], configurations[1]],
        plan: [{ testCase: a.testcase.pin, configurations: ['desktop', 'mobile'] }], baseline: { qualityGatePolicy: a.gate.pin },
        execution: { engine: { name: 'playwright-core', version: '1.65.2' }, timeoutMs: 90000, retries: 0, scripts: [
                { path: planEntry, digest: a.scope.planDigest, size: a.plan.length }, { path: configEntry, digest: a.scope.configDigest, size: a.config.length },
                { path: 'table-core-binding.txt', digest: digestTableBytes(envelope), size: envelope.length }
            ] },
        labels: ['supervised-table-core'] };
    store.writeNew(stageFile, JSON.stringify(record, null, 2) + '\n');
    const strict = createStrictEvidence('table-core', a.scope.evidencePolicyDigest, slotMatrix);
    const timer = AbortSignal.timeout(Math.min(90000, Math.max(1, g.expiresAt - Date.now())));
    const signal = cancellation ? AbortSignal.any([timer, cancellation]) : timer;
    const results = new Map(), accept = new Map();
    const outcomes = new Map(), browserVersions = new Map(), identities = new Set();
    let problem, browser;
    try {
        mkdirSync(stage, { mode: 0o700 });
        mkdirSync(join(store.dir, 'snapshot'), { mode: 0o700 });
        for (const snap of [a.testcase, a.gate]) {
            if (approval) {
                const approved = { ...snap.doc, review: { status: 'approved', approval: {
                            by: { type: 'human', id: approval.reviewerId }, at: approval.approvedAt, scope: 'single',
                        } } };
                // 内容摘要排除审核元数据；用户源资产不改，只有经过签名绑定的运行快照晋升。
                writeFileSync(join(store.dir, 'snapshot', snap.pin.id + '@' + snap.pin.version + '.json'), encode(approved), { flag: 'wx', mode: 0o600 });
            }
            else
                writeFileSync(join(store.dir, 'snapshot', snap.name), snap.bytes, { flag: 'wx', mode: 0o600 });
        }
        store.writeNew('table-core-binding.txt', envelope.toString('utf8'));
        const launched = await authority.launchBrowser({ workDirectory: stage, signal });
        browser = launched.browser;
        if (launched.engineVersion !== '1.65.2' || signal.aborted)
            throw Error();
        for (const slot of slotMatrix) {
            signal.throwIfAborted();
            if (!unchanged())
                throw Error();
            const view = await authority.openViewport({ origin: a.scope.origin, fixtureDigest, configuration: slot.id, signal });
            try {
                const owns = () => view.ownsListener() && unchanged() && !signal.aborted;
                if (!/^[a-z0-9-]{16,96}$/u.test(view.identity) || identities.has(view.identity) || !owns())
                    throw Error();
                identities.add(view.identity);
                const begin = Date.now();
                const observed = await observeTableCore(browser, { target: a.scope.origin + '/', configuration: slot.id,
                    viewport: { width: slot.width, height: slot.height }, allowFailureScreenshot: true, allowedAssets: a.scope.resources, signal, ownsListener: owns });
                if (observed.outcome === 'blocked') {
                    problem = '视口不可判定或请求超范围';
                    break;
                }
                const attachmentDir = join(stage, slot.id);
                mkdirSync(attachmentDir, { mode: 0o700 });
                const result = { retry: 0, status: observed.outcome === 'passed' ? 'passed' : 'failed', startTime: new Date(begin).toISOString(),
                    duration: Math.max(0, Date.now() - begin), stdout: '', stderr: '', errors: [], annotations: [], attachments: [],
                    steps: observed.matched.flatMap((matched, j) => matched === null ? [] : [{ category: 'expect', title: steps[j].assertion, steps: [],
                            ...(matched ? {} : { error: '保留实际业务不匹配；未采集具体对象值' }) }]) };
                results.set(slot.id, [result]);
                outcomes.set(slot.id, observed.outcome);
                const stageEvidence = (name, contentType, bytes, role, validate) => {
                    const guard = strict.admit(slot, role, bytes, observed.outcome, validate);
                    const path = join(attachmentDir, name + (role === 'observation' ? '.json' : '.png'));
                    writeFileSync(path, bytes, { flag: 'wx', mode: 0o600 });
                    accept.set(path, guard);
                    return { name, contentType, path };
                };
                const passed = observed.outcome === 'passed';
                if (!observed.observation || observed.matched[0] !== true || observed.matched[1] !== passed || !owns())
                    throw Error();
                const receipt = stageEvidence('table-observation', 'application/json', observed.observation, 'observation', b => isTableObservation(b, slot, passed));
                const meta = JSON.parse(observed.observation.toString('utf8'));
                browserVersions.set(slot.id, meta.browserVersion);
                const attachments = [receipt];
                results.set(slot.id, [{ ...result, attachments: [receipt] }]);
                if (observed.screenshot) {
                    attachments.push(stageEvidence('table-failure-selection', 'image/png', observed.screenshot, 'failed-viewport-png', b => isWebFailurePng(b, slot)));
                }
                results.set(slot.id, [{ ...result, attachments }]);
            }
            finally {
                await view.close();
            }
        }
    }
    catch {
        problem ??= '受监督表格执行中止或证据拒绝';
    }
    finally {
        try {
            await browser?.close();
        }
        catch {
            problem ??= '浏览器清理未确认';
        }
    }
    if (!strict.complete(outcomes) || strictStageHasUnexpected(stage, new Set(accept.keys())))
        problem ??= '严格证据缺失或存在未授权临时文件';
    const converted = convertRun({ runId: id, items: [{ testCase: a.testcase.pin, tests: new Map(slotMatrix.map(v => [v.id, v.id])) }], results,
        completed: !problem, executedBy: actor, secrets: [], newId: createAssetId, now: () => new Date().toISOString() });
    try {
        for (const r of converted.executions)
            store.writeNew('executions/' + r.id + '.json', JSON.stringify(r, null, 2) + '\n');
        for (const e of converted.evidence) {
            const guard = e.source.kind === 'text' ? undefined : accept.get(e.source.path);
            if (!guard || e.description !== TABLE_OBSERVATION && e.description !== TABLE_FAILURE) {
                problem ??= '证据来源未经批准';
                continue;
            }
            const kept = store.storeEvidence(e, stage, guard);
            if (!('digest' in kept)) {
                problem ??= '合规证据入库未完成';
                continue;
            }
            store.writeNew('evidence/' + kept.id + '.json', JSON.stringify(kept, null, 2) + '\n');
        }
    }
    catch {
        problem ??= '结果写入异常';
    }
    finally {
        try {
            store.remove('.work');
        }
        catch {
            problem ??= '临时目录未确认清理';
        }
    }
    const finishConfig = record.configurations.map(c => {
        const version = browserVersions.get(c.id);
        return version ? { ...c, browser: { name: 'chrome', version } } : c;
    });
    store.replace(stageFile, JSON.stringify({ ...record, configurations: finishConfig, state: problem ? 'aborted' : 'completed', finishedAt: new Date().toISOString(),
        ...(problem ? { abortReason: { category: 'table-core-evidence', message: problem } } : {}) }, null, 2) + '\n');
    return { runId: id, dir: store.dir, assessment: assess(scanAssetPath(store.dir)) };
}
