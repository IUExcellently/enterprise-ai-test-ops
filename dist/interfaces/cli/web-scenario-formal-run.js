import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { arch, platform, release, tmpdir } from 'node:os';
import { extname, join, sep } from 'node:path';
import { RunStore } from '../../adapters/fs-run-store/store.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { reserveWebRoundConsumption } from '../../adapters/fs-run-store/web-round-consumption.js';
import { checkRunSpace } from '../../adapters/fs-run-store/volume-space.js';
import { createScenarioTransport } from '../../adapters/http-api/web-scenario-transport.js';
import { observeWebScenario } from '../../adapters/playwright/web-scenario-observer.js';
import { createAssetId, indexAssets } from '../../core/assets/index.js';
import { assess } from '../../core/assessment/model.js';
import { bindScenarioExecution, verifyScenarioGrant } from '../../core/generation/web-scenario-formal.js';
import { makeWebScenarioReview, WEB_SCENARIO_MAX_BYTES } from '../../core/generation/web-scenario-review.js';
import { convertRun } from '../../core/run/index.js';
import { projectWebScenarioObservation } from '../../core/run/web-scenario-observation.js';
import { isWebFailurePng, WEB_EVIDENCE_POLICY_DIGEST, WEB_FAILURE_DESCRIPTION, WEB_OBSERVATION_DESCRIPTION } from '../../core/run/web-evidence-policy.js';
import { createStrictEvidence, strictEvidenceDigest } from '../../core/strict-evidence/index.js';
import { strictStageHasUnexpected } from '../../adapters/fs-run-store/strict-stage.js';
import { loadReviewFile } from './review-bundle.js';
const sha = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const deny = () => { throw Error('web-scenario-preflight'); };
const nonEmpty = (v) => { if (!v.length)
    return deny(); return [v[0], ...v.slice(1)]; };
const files = [
    'interfaces/cli/web-scenario-formal-run.js', 'adapters/http-api/web-scenario-transport.js',
    'adapters/playwright/web-scenario-observer.js', 'adapters/playwright/web-scenario-layout.js',
    'adapters/playwright/ui-layout.js', 'adapters/playwright/web-ui-assertion.js', 'core/run/web-scenario-observation.js',
    'core/run/web-evidence-policy.js', 'adapters/fs-run-store/store.js', 'adapters/fs-run-store/web-round-consumption.js',
    'core/generation/web-scenario-formal.js', 'core/generation/web-scenario-route-fence.js', 'core/generation/web-scenario-review.js',
    'core/run/convert.js', 'core/assessment/model.js', 'core/assessment/web-viewport-evidence.js', 'core/assessment/rules.js',
    'core/strict-evidence/index.js', 'adapters/fs-run-store/strict-stage.js',
    'core/assets/generated/schemas.js', 'core/evidence-budget/index.js',
];
function runnerDigest() {
    const h = createHash('sha256').update('ai-testops:web-scenario-runner:v1\0');
    for (const name of files) {
        const data = readFileSync(new URL('../../' + name, import.meta.url));
        h.update(name + '\0' + data.length + '\0').update(data);
    }
    return 'sha256:' + h.digest('hex');
}
function approvedAssets(assets, caseRef, gateRef) {
    const scan = scanAssetPath(assets), index = indexAssets(scan);
    if (scan.mode !== 'collection' || !index.report.ok)
        return deny();
    const parse = (ref) => {
        const x = /^([a-z][a-z0-9-]*)@([1-9][0-9]{0,8})$/u.exec(ref);
        if (!x)
            return deny();
        return { id: x[1], version: Number(x[2]) };
    };
    const loadApproved = (kind, ref) => {
        const matches = index.documents.filter(d => d.kind === kind && d.document.id === ref.id && 'version' in d.document && d.document.version === ref.version);
        const d = matches[0];
        if (!d || matches.length !== 1 || !d.digest || !('review' in d.document) || d.document.review.status !== 'approved' || d.document.review.approval?.by.type !== 'human')
            return deny();
        const abs = join(assets, d.file);
        if (realpathSync(abs) !== abs)
            return deny();
        const entry = scan.entries.find(e => e.path === d.file);
        if (!entry)
            return deny();
        // 只复制同一已校验快照字节，独立读回用于执行前漂移检查。
        const bytes = Buffer.from(entry.bytes);
        if (!loadReviewFile(abs, 5 * 1024 * 1024).equals(bytes))
            return deny();
        const pin = { id: ref.id, version: ref.version, digest: d.digest };
        return { d, abs, bytes, pin, leaf: ref.id + '@' + ref.version + extname(d.file) };
    };
    const test = loadApproved('TestCase', parse(caseRef)), gate = loadApproved('QualityGatePolicy', parse(gateRef));
    if (test.d.document.kind !== 'TestCase' || test.d.document.testType !== 'ui' || test.d.document.automation?.status !== 'automated')
        return deny();
    const unique = (refs) => [...new Map(refs.map(r => [r.id + '@' + r.version, r])).values()];
    const exact = (r) => { if (r.version === undefined)
        return deny(); return { id: r.id, version: r.version }; };
    const ac = unique(test.d.document.covers.map(exact)).map(r => loadApproved('AcceptanceCriterion', r));
    if (!ac.length)
        return deny();
    const req = unique(ac.map(({ d }) => { if (d.document.kind !== 'AcceptanceCriterion')
        return deny(); return exact(d.document.requirement); })).map(r => loadApproved('Requirement', r));
    return { test, gate, ac, req, all: [test, gate, ...ac, ...req] };
}
/** 纯离线装配，不启动服务、浏览器或调用授权回调。 */
export function assembleScenarioRun(input) {
    const assets = realpathSync(input.assets), runsDir = realpathSync(input.runsDir);
    if (!statSync(runsDir).isDirectory() || runsDir === assets || runsDir.startsWith(assets + sep) || assets.startsWith(runsDir + sep))
        return deny();
    const planBytes = loadReviewFile(input.file, WEB_SCENARIO_MAX_BYTES), scopeBytes = loadReviewFile(input.scopeFile, WEB_SCENARIO_MAX_BYTES);
    const review = makeWebScenarioReview(planBytes, scopeBytes, input.target, input.viewports, 'failure-screenshot');
    const snap = approvedAssets(assets, input.caseRef, input.gateRef);
    const destinationDigest = sha('ai-testops:web-scenario-output:v1\0' + runsDir);
    const binding = bindScenarioExecution(review, { fixtureDigests: input.fixtureDigests, runnerDigest: runnerDigest(), destinationDigest,
        evidencePolicyDigest: sha(WEB_EVIDENCE_POLICY_DIGEST + strictEvidenceDigest('scenario-core')), assets: snap.all.map(a => a.pin), limits: input.limits, posts: input.posts });
    return { assets, runsDir, planBytes, scopeBytes, review, snap, binding };
}
/** 内部可信执行入口，不暴露给普通 CLI。已有 Web 证据门禁对本路径同样生效。 */
export async function runSupervisedScenario(input, authority, cancellation) {
    const a = assembleScenarioRun(input), { binding, review, snap } = a;
    const g = await authority.acquire(binding);
    if (!g || cancellation?.aborted || checkRunSpace(tmpdir(), a.runsDir))
        return deny();
    const { roundKey, fixtureDigest } = verifyScenarioGrant(g.approvalBytes, binding, g.round, Date.now());
    const ledger = realpathSync(g.ledgerDir);
    if ([a.runsDir, a.assets].some(p => ledger === p || ledger.startsWith(p + sep)))
        return deny();
    const unchanged = () => a.planBytes.equals(loadReviewFile(input.file, WEB_SCENARIO_MAX_BYTES)) &&
        a.scopeBytes.equals(loadReviewFile(input.scopeFile, WEB_SCENARIO_MAX_BYTES)) && runnerDigest() === binding.scope.runnerDigest &&
        snap.all.every(s => s.bytes.equals(loadReviewFile(s.abs, 5 * 1024 * 1024)));
    if (!unchanged())
        return deny();
    reserveWebRoundConsumption(ledger, roundKey, binding.executionDigest);
    const limits = binding.scope.limits;
    const runId = createAssetId('TestRun'), store = RunStore.create(a.runsDir, runId), startedAt = new Date().toISOString();
    const cfg = nonEmpty(review.viewports.map(viewport => ({ id: 'web-' + viewport.width + 'x' + viewport.height,
        browser: { name: 'chromium' }, os: { name: platform(), version: release() + ' ' + arch() }, viewport })));
    const bindingMirror = { executionDigest: binding.executionDigest, fixtureDigest, runnerDigest: binding.scope.runnerDigest,
        evidencePolicyDigest: binding.scope.evidencePolicyDigest, round: g.round, maxRequests: limits.maxRequests, maxPostRequests: limits.maxPostRequests };
    const bindingSidecar = JSON.stringify({ version: 2, runId, ...bindingMirror }) + '\n';
    const manifest = {
        schemaVersion: 1, kind: 'TestRun', id: runId, title: '受监督多页面合成 Web', purpose: 'formal', state: 'running',
        createdAt: startedAt, startedAt, recordedBy: { type: 'program', id: 'ai-testops' },
        trigger: { type: 'manual', by: { type: 'program', id: 'testops-supervisor' } }, environment: { id: 'local', baseUrl: review.target },
        configurations: cfg, plan: [{ testCase: snap.test.pin, configurations: nonEmpty(cfg.map(c => c.id)) }],
        baseline: { qualityGatePolicy: snap.gate.pin, requirements: snap.req.map(s => s.pin), acceptanceCriteria: snap.ac.map(s => s.pin) },
        execution: { engine: { name: 'playwright', version: '1.65.2' }, timeoutMs: limits.timeoutMs, retries: 0,
            scripts: [{ path: 'approved-web-plan.json', digest: review.planDigest, size: a.planBytes.length },
                { path: 'approved-web-scope.json', digest: review.scopeDigest, size: a.scopeBytes.length }],
            declarativeWeb: { planDigest: review.planDigest, reviewDigest: review.reviewDigest, executionDigest: binding.executionDigest,
                scenarioBinding: { digest: sha(bindingSidecar), ...bindingMirror } } },
        labels: ['declarative-web-plan', 'declarative-web-scenario'],
    };
    const manifestFile = runId + '.json';
    store.writeNew(manifestFile, JSON.stringify(manifest, null, 2) + '\n');
    const stage = join(store.dir, '.work');
    const time = AbortSignal.timeout(limits.timeoutMs), signal = cancellation ? AbortSignal.any([time, cancellation]) : time;
    const observations = new Map();
    const digests = new Map();
    const strict = createStrictEvidence('scenario-core', strictEvidenceDigest('scenario-core'), cfg.map(c => ({ id: c.id, ...c.viewport })));
    const outcomes = new Map();
    const captures = new Map(), identities = new Set();
    const failurePaths = new Map();
    let browser, problem;
    const origin = new URL(review.target).origin;
    let sent = 0, posted = 0;
    try {
        mkdirSync(join(store.dir, 'snapshot'), { mode: 0o700 });
        for (const s of snap.all) {
            writeFileSync(join(store.dir, 'snapshot', s.leaf), s.bytes, { flag: 'wx', mode: 0o600 });
        }
        mkdirSync(stage, { mode: 0o700 });
        store.writeNew('web-scenario-binding.txt', bindingSidecar);
        for (const c of cfg) {
            signal.throwIfAborted();
            if (!unchanged())
                return deny();
            const handle = await authority.openViewport({ target: review.target, fixtureDigest, configuration: c.id, signal });
            try {
                if (!/^[a-z0-9-]{16,96}$/u.test(handle.identity) || identities.has(handle.identity) || !handle.ownsListener(origin, fixtureDigest))
                    return deny();
                identities.add(handle.identity);
                if (!browser) {
                    const launched = await authority.launchBrowser({ workDirectory: stage, signal });
                    browser = launched.browser;
                    if (launched.engineVersion !== '1.65.2')
                        return deny();
                }
                const routes = review.routes.filter(r => r.method === 'GET' || binding.scope.posts.some(p => {
                    const op = review.operations[p.step - 1];
                    return op?.op === 'submit' && op.request.path === r.path;
                })).map(r => ({
                    method: r.method === 'GET' ? 'GET' : 'POST', path: r.path, redirect: r.redirect,
                    ...(r.method === 'POST' ? { allowedBodies: binding.scope.posts.filter(p => {
                            const op = review.operations[p.step - 1];
                            return op?.op === 'submit' && op.request.path === r.path;
                        }).map(p => p.body) } : {}),
                }));
                const channel = createScenarioTransport({ origin, routes, ownsListener: () => handle.ownsListener(origin, fixtureDigest) && unchanged(),
                    maxRequests: limits.maxRequests - sent, maxPostRequests: limits.maxPostRequests - posted, maxRequestBytes: limits.maxRequestBytes,
                    maxResponseBytes: limits.maxResponseBytes, timeoutMs: limits.requestTimeoutMs });
                const viewDir = join(stage, c.id);
                mkdirSync(viewDir, { mode: 0o700 });
                const pngPath = join(viewDir, 'approved-web-failure.png'), receiptPath = join(viewDir, 'declarative-web-observations.json');
                const begin = Date.now();
                const receipt = await observeWebScenario(browser, { planBytes: a.planBytes, scopeBytes: a.scopeBytes, target: review.target,
                    viewports: input.viewports, evidence: 'failure-screenshot', expectedReviewDigest: review.reviewDigest, viewport: c.viewport,
                    timeoutMs: limits.timeoutMs, cancellation: signal }, { exchange: channel.exchange,
                    allowPost: (step, fields) => binding.scope.posts.some(p => p.step === step && p.body === new URLSearchParams(fields.map(([k, v]) => [k, v])).toString()) }, {
                    planDigest: review.planDigest, reviewDigest: review.reviewDigest, viewport: c.viewport,
                    onFailurePng(ev) {
                        if (captures.has(c.id) || ev.planDigest !== review.planDigest || ev.reviewDigest !== review.reviewDigest ||
                            ev.viewport.width !== c.viewport.width || ev.viewport.height !== c.viewport.height || !isWebFailurePng(ev.png, { id: c.id, ...c.viewport }))
                            throw Error('web-evidence-mismatch');
                        const vp = { id: c.id, ...c.viewport };
                        const accept = strict.admit(vp, 'failed-viewport-png', ev.png, 'failed', b => isWebFailurePng(b, vp));
                        writeFileSync(pngPath, ev.png, { mode: 0o600, flag: 'wx' });
                        captures.set(c.id, ev.step);
                        digests.set(pngPath, accept);
                    },
                });
                const usage = channel.stats();
                sent += usage.requests;
                posted += usage.postRequests;
                if (usage.terminal === 'post-outcome-unknown')
                    problem = 'POST 已发出但结果未核实，禁止重放';
                const norm = projectWebScenarioObservation(Buffer.from(JSON.stringify(receipt)), review, c.viewport, { startTime: new Date(begin).toISOString(), duration: Math.min(90000, Math.max(0, Date.now() - begin)) });
                observations.set(c.id, [norm.report]);
                if (norm.outcome !== 'passed' && norm.outcome !== 'failed') {
                    problem ??= '当前视口不可判定；未继续后续视口';
                    break;
                }
                outcomes.set(c.id, norm.outcome);
                const json = Buffer.from(norm.body);
                const accept = strict.admit({ id: c.id, ...c.viewport }, 'observation', json, norm.outcome, b => b.equals(json));
                writeFileSync(receiptPath, json, { mode: 0o600, flag: 'wx' });
                digests.set(receiptPath, accept);
                const fileAttachments = [{ name: 'declarative-web-observations', contentType: 'application/json', path: receiptPath }];
                const failedStep = receipt.steps.find(s => s.status === 'failed')?.step;
                if (failedStep && captures.get(c.id) === failedStep && norm.outcome === 'failed') {
                    failurePaths.set(pngPath, failedStep);
                    fileAttachments.push({ name: 'approved-web-failure', contentType: 'image/png', path: pngPath });
                }
                else if (norm.outcome === 'failed' || captures.has(c.id))
                    problem = '证据不满足白名单或缺少必要失败截图';
                observations.set(c.id, [{ ...norm.report, attachments: fileAttachments }]);
            }
            finally {
                await handle.close();
            }
        }
    }
    catch {
        problem ??= signal.aborted ? '受监督场景中止' : '受监督场景执行异常';
    }
    finally {
        try {
            await browser?.close();
        }
        catch {
            problem ??= '浏览器清理未确认';
        }
    }
    if (!strict.complete(outcomes) || strictStageHasUnexpected(stage, new Set(digests.keys())))
        problem ??= '严格证据不完整或存在未知临时文件';
    const recorded = convertRun({ runId, items: [{ testCase: snap.test.pin, tests: new Map(cfg.map(c => [c.id, c.id])) }],
        results: observations, completed: !problem, executedBy: { type: 'program', id: 'ai-testops' }, secrets: [], now: () => new Date().toISOString(), newId: createAssetId });
    try {
        for (const x of recorded.executions)
            store.writeNew('executions/' + x.id + '.json', JSON.stringify(x, null, 2) + '\n');
        for (const plan of recorded.evidence) {
            const accept = plan.source.kind !== 'text' ? digests.get(plan.source.path) : undefined;
            if (!accept || (plan.description !== WEB_OBSERVATION_DESCRIPTION && plan.description !== WEB_FAILURE_DESCRIPTION)) {
                problem ??= '超出正式 Web 证据白名单';
                continue;
            }
            const step = plan.source.kind === 'file' ? failurePaths.get(plan.source.path) : undefined;
            const evidence = store.storeEvidence(step === undefined ? plan : { ...plan, step: 's' + step }, stage, accept);
            if (!('digest' in evidence)) {
                problem ??= '批准证据未能完整入库';
                continue;
            }
            store.writeNew('evidence/' + evidence.id + '.json', JSON.stringify(evidence, null, 2) + '\n');
        }
    }
    catch {
        problem ??= '正式记录写入异常';
    }
    finally {
        try {
            store.remove('.work');
        }
        catch {
            problem ??= '临时目录清理异常';
        }
    }
    store.replace(manifestFile, JSON.stringify({ ...manifest, state: problem ? 'aborted' : 'completed', finishedAt: new Date().toISOString(),
        ...(problem ? { abortReason: { category: time.aborted ? 'timeout' : cancellation?.aborted ? 'cancelled' : 'engine-error', message: problem } } : {}) }, null, 2) + '\n');
    return { runId, dir: store.dir, assessment: assess(scanAssetPath(store.dir)) };
}
