import { parseWorkorderV7, workorderTarget } from '../../core/project-explorer/workorder-v7.js';
import { preflightReviewedV6Catalog } from '../../core/project-explorer/reviewed-v6-catalog.js';
import { parseReviewedV6 } from '../../core/project-explorer/bounded-v6.js';
import { parsePersonnelOperations, sameAssertionValue, validAssertionValue } from '../../core/project-explorer/personnel-v5.js';
import { personnelTarget } from './personnel-search-fixture.js';
import { verify } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, mkdtemp, open, realpath, rm, writeFile } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { chromium } from 'playwright-core';
import { canonicalJson } from '../../core/assets/digest.js';
import { isValidAssetId } from '../../core/assets/ids.js';
import { strictEvidenceDigest } from '../../core/strict-evidence/index.js';
import { explicitScopePublicTrust } from '../../core/project-scope-review/detached.js';
import { assertLiveIndependentDispatchApproval } from '../../core/project-scope-review/stage-e-approval.js';
import { courseTarget, oldTarget, reviewedFixtureBytes } from './reviewed-dispatch-assets.js';
import {} from './reviewed-dispatch-assets.js';
import { isJointPersonnelMode } from '../../core/ui-reference/personnel-scenario.js';
import { resolveReviewedViewport } from '../../core/project-explorer/reviewed-viewport.js';
import { dispatchArgs, dispatchHash, dispatchWrapper, inspectReviewedDispatchExecutor } from './reviewed-dispatch-executor.js';
export { inspectReviewedDispatchExecutor } from './reviewed-dispatch-executor.js';
const bad = (why) => { throw Error('reviewed-dispatch-' + why); };
const sha = (s) => /^sha256:[a-f0-9]{64}$/u.test(s);
function planFor(approval, raw) {
    if (!(raw instanceof Uint8Array) || !raw.length || raw.length > 65536 || dispatchHash(raw) !== approval.planDigest)
        return bad('plan-bytes');
    // 上游已针对相同原始字节重验完整协议，此处再次收窄到执行器实际可以安全派发的一种夹具。
    const p = JSON.parse(Buffer.from(raw).toString('utf8'));
    if (![3, 4, 5, 6, 7].includes(p.version) || !(p.version === 7 ? p.targetId === workorderTarget : p.version === 6 ? (p.targetId === 'synthetic-room-booking' || p.targetId === personnelTarget || p.targetId === courseTarget) : p.version === 5 ? p.targetId === personnelTarget : p.targetId === oldTarget || p.version === 4 && p.targetId === courseTarget) || p.roleId !== 'synthetic-guest' || !resolveReviewedViewport(p.viewportId, p.targetId, p.version) ||
        !isValidAssetId('TestCase', 'tc-' + p.caseId) || !Number.isSafeInteger(p.caseVersion) || p.caseVersion < 1 ||
        !Array.isArray(p.evidence) || p.evidence.length !== 1 || p.evidence[0] !== 'structured-observation' ||
        !Number.isSafeInteger(p.maxDurationMs) || p.maxDurationMs < 1 || p.maxDurationMs > 90000 || !Number.isSafeInteger(p.maxOperations) ||
        !Array.isArray(p.operations) || (p.version === 3 ? p.operations.length !== 2 : p.operations.length < 1 || p.operations.length > 24) || !Array.isArray(p.assertions) || (p.version === 3 ? p.assertions.length !== 4 : p.assertions.length < 1 || p.assertions.length > 64) ||
        p.operations.length + p.assertions.length > p.maxOperations)
        return bad('plan-scope');
    if (p.version === 7) {
        parseWorkorderV7(p, p.operations.map(o => o.stepId));
        return p;
    }
    if (p.version === 6) {
        parseReviewedV6(p, p.operations.map(o => o.stepId));
        return p;
    }
    if (p.version === 5) {
        parsePersonnelOperations(p, p.operations.map(o => o.stepId));
        return p;
    }
    if (p.version === 4) {
        const steps = new Set(), ids = new Set();
        for (const op of p.operations) {
            if (!op || !op.stepId || steps.has(op.stepId) || op.kind !== 'select-option' || ![op.label, op.fromOption, op.option].every(x => typeof x === 'string' && x.trim() && x.length <= 128) || !p.assertions.some(a => a.stepId === op.stepId))
                return bad('operation');
            steps.add(op.stepId);
        }
        for (const a of p.assertions) {
            if (!a || !steps.has(a.stepId) || !a.id || ids.has(a.id) || !['visible', 'required', 'enabled'].includes(a.kind) || typeof a.expected !== 'boolean' || typeof a.label !== 'string' || !a.label.trim() || a.label.length > 128)
                return bad('assertion-coverage');
            ids.add(a.id);
        }
        return p;
    }
    const labels = ['自取', '配送'];
    let before = labels[0];
    const issued = new Set(), ids = new Set();
    for (const op of p.operations) {
        if (!op || issued.has(op.stepId) || op.kind !== 'select-option' || op.label !== '交接方式' || op.fromOption !== before || !labels.includes(op.option))
            return bad('operation');
        before = op.option;
        issued.add(op.stepId);
        const aa = p.assertions.filter(a => a.stepId === op.stepId);
        if (aa.length !== 2 || new Set(aa.map(a => a.kind)).size !== 2 || aa.some(a => !['visible', 'required'].includes(a.kind) || a.label !== '配送地点' || typeof a.expected !== 'boolean' || ids.has(a.id) || !ids.add(a.id)))
            return bad('assertion-coverage');
    }
    return p;
}
export function prepareSyntheticDispatchPermit(approval, planBytes, spec, trust, w, now, catalog) {
    const who = assertLiveIndependentDispatchApproval(approval, trust, now), plan = planFor(approval, planBytes);
    if (Object.keys(spec).sort().join(',') !== 'contextDigest,evidencePolicyDigest,ledgerDirectory,mode,runId' || !(isJointPersonnelMode(spec.mode) ? plan.version === 6 && plan.targetId === personnelTarget : ['normal', 'fault', 'recovery'].includes(spec.mode) && plan.viewportId === 'desktop-1280x720') ||
        !isValidAssetId('TestRun', spec.runId) || !sha(spec.contextDigest) || spec.evidencePolicyDigest !== strictEvidenceDigest('reviewed-dispatch-core') ||
        !isAbsolute(spec.ledgerDirectory) || resolve(spec.ledgerDirectory) !== spec.ledgerDirectory || !Number.isSafeInteger(w.issuedAtMs) || !Number.isSafeInteger(w.expiresAtMs) ||
        w.issuedAtMs < approval.issuedAtMs || w.issuedAtMs > now || now >= w.expiresAtMs || w.expiresAtMs > approval.expiresAtMs ||
        !/^[A-Za-z0-9_-]{16,96}$/u.test(w.nonce))
        return bad('permit-scope');
    const catalogBinding = (() => {
        if (catalog === undefined)
            return {};
        if (plan.version !== 6 || catalog.approval.issuedAtMs > w.issuedAtMs || catalog.approval.expiresAtMs < w.expiresAtMs)
            return bad('catalog-window');
        const reviewer = assertLiveIndependentDispatchApproval(approval, catalog.trust, now);
        if (reviewer.reviewerId === who.reviewerId || reviewer.reviewerKeyDigest === who.reviewerKeyDigest)
            return bad('catalog-independence');
        // 三个上游审核字段已绑定原始计划摘要；其余未知字段不得通过目录检查。
        const capabilityPlan = Object.fromEntries(Object.entries(plan).filter(([k]) => !['packetId', 'mergeDigest', 'stopConditions'].includes(k)));
        const receipt = preflightReviewedV6Catalog({ catalogBytes: catalog.catalogBytes, approval: catalog.approval, signature: catalog.signature,
            fixtureBytes: reviewedFixtureBytes(spec.mode, plan.targetId), mode: spec.mode, plan: capabilityPlan, stepIds: plan.operations.map(x => x.stepId) }, catalog.trust, now);
        return { catalogReview: { ...reviewer, catalogDigest: receipt.catalogDigest, revision: receipt.revision, fixtureDigest: receipt.fixtureDigest,
                reviewDigest: dispatchHash(canonicalJson({ approval: catalog.approval, signature: catalog.signature })) } };
    })();
    const message = { ...catalogBinding, purpose: 'owned-synthetic-browser-dispatch-v1', ...who, issuedAtMs: w.issuedAtMs, expiresAtMs: w.expiresAtMs, nonce: w.nonce,
        approvalDigest: approval.approvalDigest, planDigest: approval.planDigest, executorDigest: approval.executorDigest, caseId: 'tc-' + plan.caseId,
        caseVersion: plan.caseVersion, roleId: plan.roleId, targetId: plan.targetId, viewportId: plan.viewportId, runId: spec.runId,
        contextDigest: spec.contextDigest, evidencePolicyDigest: spec.evidencePolicyDigest, ledgerDigest: dispatchHash(spec.ledgerDirectory),
        mode: spec.mode, documentDigest: dispatchHash(reviewedFixtureBytes(spec.mode, plan.targetId)), maxDurationMs: plan.maxDurationMs, maxOperations: plan.maxOperations };
    return { message, signingBytesBase64: Buffer.from(canonicalJson(message)).toString('base64') };
}
async function reserve(path, key, record) {
    if (typeof process.getuid !== 'function' || await realpath(path) !== path)
        return bad('ledger-path');
    const dir = await lstat(path);
    if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o777) !== 0o700)
        return bad('ledger-private');
    const h = await open(path, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
        const stat = await h.stat();
        if (stat.ino !== dir.ino || stat.dev !== dir.dev)
            return bad('ledger-changed');
        const file = await open(join(path, key), constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_WRONLY, 0o600);
        try {
            await file.writeFile(JSON.stringify(record) + '\n');
            await file.sync();
        }
        finally {
            await file.close();
        }
        await h.sync();
        const end = await lstat(path);
        if (stat.ino !== end.ino || stat.dev !== end.dev)
            return bad('ledger-changed');
    }
    finally {
        await h.close();
    }
}
const results = new WeakMap();
export function isReviewedDispatchResult(v) {
    if (!v || typeof v !== 'object' || !results.has(v))
        return false;
    try {
        return results.get(v) === dispatchHash(canonicalJson(v));
    }
    catch {
        return false;
    }
}
/** 只能派发随产品交付的固定无网工程资产。不能向真实目标、外部站点或任意脚本签发许可。 */
export async function runReviewedSyntheticDispatch(input) {
    const raw = Buffer.from(input.planBytes), { approval, registerRun } = input, spec = { ...input.spec }, trust = { ...input.trust }, w = { ...input.window };
    const { message, signingBytesBase64 } = prepareSyntheticDispatchPermit(approval, raw, spec, trust, w, Date.now(), input.catalog);
    const sig = Buffer.from(input.signature, 'base64url');
    if (sig.length !== 64 || sig.toString('base64url') !== input.signature || !verify(null, Buffer.from(signingBytesBase64, 'base64'), explicitScopePublicTrust(trust).key, sig))
        return bad('permit-signature');
    const p = planFor(approval, raw), executor = await inspectReviewedDispatchExecutor(spec.mode, p.targetId, p.viewportId), approvedViewport = resolveReviewedViewport(p.viewportId, p.targetId, p.version);
    if (executor.executorDigest !== message.executorDigest)
        return bad('component-drift');
    const permitDigest = dispatchHash(canonicalJson({ message, sig: input.signature }));
    const check = () => { if (Date.now() >= w.expiresAtMs)
        return bad('permit-expired'); };
    check();
    // 先占 E，之后即使登记、启动或中途失败也不释放占位，不重放未知结果。
    await reserve(spec.ledgerDirectory, 'dispatch-' + message.approvalDigest.slice(7) + '.json', { version: 1, state: 'spent-no-replay', runId: spec.runId, permitDigest });
    check();
    await registerRun();
    check();
    const start = Date.now(), end = Math.min(w.expiresAtMs, start + p.maxDurationMs);
    const remaining = () => { const t = end - Date.now(); if (t <= 0)
        return bad('deadline'); return t; };
    const dir = await mkdtemp('/private/tmp/testops-reviewed-dispatch-');
    try {
        const home = join(dir, 'home'), tmp = join(dir, 'tmp'), wrapper = join(dir, 'chrome');
        await mkdir(home, { mode: 0o700 });
        await mkdir(tmp, { mode: 0o700 });
        await writeFile(wrapper, dispatchWrapper, { flag: 'wx', mode: 0o700 });
        // 跨进程对账用：先固定即将派发的事实。标记不证明浏览器已启动，更不授权重试。
        check();
        await reserve(spec.ledgerDirectory, 'dispatch-start-' + message.approvalDigest.slice(7) + '.json', { version: 1, state: 'dispatch-boundary-crossed', runId: spec.runId, permitDigest });
        const browser = await chromium.launch({ executablePath: wrapper, timeout: Math.min(8000, remaining()), env: { HOME: home, TMPDIR: tmp, PATH: '/usr/bin:/bin' }, args: [...dispatchArgs] });
        let timer;
        try {
            timer = setTimeout(() => { void browser.close().catch(() => { }); }, remaining());
            timer.unref();
            const browserVersion = browser.version();
            if (browserVersion !== executor.manifest.chromeVersion)
                return bad('browser-version');
            const context = await browser.newContext({ offline: true, serviceWorkers: 'block', acceptDownloads: false, viewport: { width: approvedViewport.width, height: approvedViewport.height }, deviceScaleFactor: approvedViewport.dpr });
            let violations = 0;
            await context.route('**/*', r => { violations++; return r.abort(); });
            await context.routeWebSocket('**/*', s => { violations++; return s.close(); });
            const page = await context.newPage();
            context.on('page', popup => { violations++; void popup.close().catch(() => { }); });
            page.on('download', d => { violations++; void d.cancel().catch(() => { }); });
            const url = 'data:text/html;base64,' + reviewedFixtureBytes(spec.mode, p.targetId).toString('base64');
            await page.goto(url, { waitUntil: 'load', timeout: remaining() });
            const viewport = await page.evaluate(() => { const w = globalThis; return { width: w.innerWidth, height: w.innerHeight, dpr: w.devicePixelRatio }; });
            if (viewport.width !== approvedViewport.width || viewport.height !== approvedViewport.height || viewport.dpr !== approvedViewport.dpr)
                return bad('viewport');
            const assertions = [];
            for (const op of p.operations) {
                remaining();
                if (violations || page.url() !== url)
                    return bad('boundary');
                if ('from' in op) {
                    if (p.version !== 7)
                        return bad('navigation-version');
                    const before = page.getByRole('region', { name: op.from, exact: true }), control = before.getByRole(op.kind === 'choose-tab' ? 'tab' : 'button', { name: op.label, exact: true });
                    if (await before.count() !== 1 || await control.count() !== 1 || !await control.isVisible() || !await control.isEnabled())
                        return bad('precondition');
                    await control.click({ timeout: remaining() });
                    const a = p.assertions.find(x => x.stepId === op.stepId);
                    if (!a || violations || page.url() !== url)
                        return bad('navigation-boundary');
                    const result = page.getByRole('region', { name: op.to, exact: true }), count = await result.count();
                    if (count > 1)
                        return bad('ambiguous-region');
                    const actual = count === 1 && await result.isVisible();
                    assertions.push({ ...a, actual, passed: actual === a.expected, observedAt: new Date().toISOString() });
                    continue;
                }
                if (p.version === 6) {
                    const control = page.getByLabel(op.label, { exact: true }), timeout = remaining();
                    if (await control.count() !== 1 || !await control.isVisible() || !await control.isEnabled())
                        return bad('precondition');
                    if (op.kind === 'set-checked') {
                        if (await control.getAttribute('type') !== 'checkbox' || await control.isChecked() !== op.fromChecked)
                            return bad('precondition');
                        await control.setChecked(op.checked, { timeout });
                    }
                    else if (op.kind === 'select-option') {
                        if (await control.locator('option:checked').textContent({ timeout }) !== op.fromOption || await control.getByRole('option', { name: op.option, exact: true }).count() !== 1)
                            return bad('precondition');
                        await control.selectOption({ label: op.option }, { timeout });
                    }
                    else {
                        if (!await control.isEditable() || await control.inputValue({ timeout }) !== op.fromText)
                            return bad('precondition');
                        if (op.kind === 'clear')
                            await control.clear({ timeout });
                        else
                            await control.fill(op.text, { timeout });
                    }
                    for (const a of p.assertions.filter(x => x.stepId === op.stepId)) {
                        const t = page.getByLabel(a.label, { exact: true });
                        if (await t.count() !== 1)
                            return bad('field');
                        const actual = a.kind === 'input-text' ? await t.inputValue({ timeout: remaining() }) : a.kind === 'item-count' ? await t.getByRole('listitem').count() : a.kind === 'ordered-items' ? await t.getByRole('listitem').allTextContents() : a.kind === 'visible' ? await t.isVisible() : a.kind === 'enabled' ? await t.isEnabled() : a.kind === 'checked' ? await t.isChecked({ timeout: remaining() }) :
                            await t.getAttribute(a.kind === 'required' ? 'required' : 'readonly', { timeout: remaining() }) !== null;
                        if (!validAssertionValue(a.kind, actual))
                            return bad('observation-domain');
                        assertions.push({ ...a, actual, passed: sameAssertionValue(actual, a.expected), observedAt: new Date().toISOString() });
                    }
                    continue;
                }
                if (op.kind === 'set-checked')
                    return bad('operation');
                if (op.kind !== 'select-option') {
                    const box = page.getByRole('searchbox', { name: '人员查询', exact: true }), list = page.getByRole('list', { name: '查询结果', exact: true });
                    if (p.version !== 5 || await box.count() !== 1 || await list.count() !== 1 || !await box.isVisible() || !await box.isEditable() || await box.inputValue({ timeout: remaining() }) !== op.fromText)
                        return bad('precondition');
                    if (op.kind === 'clear')
                        await box.clear({ timeout: remaining() });
                    else
                        await box.fill(op.text, { timeout: remaining() });
                    for (const a of p.assertions.filter(x => x.stepId === op.stepId)) {
                        remaining();
                        const rows = list.getByRole('listitem');
                        const actual = a.kind === 'input-text' ? await box.inputValue({ timeout: remaining() }) : a.kind === 'item-count' ? await rows.count() : await rows.allTextContents();
                        if (!validAssertionValue(a.kind, actual))
                            return bad('observation-domain');
                        assertions.push({ ...a, actual, passed: sameAssertionValue(a.expected, actual), observedAt: new Date().toISOString() });
                    }
                    continue;
                }
                const control = page.getByLabel(op.label, { exact: true });
                if (await control.count() !== 1 || !await control.isVisible() || !await control.isEnabled() || await control.locator('option:checked').textContent({ timeout: remaining() }) !== op.fromOption || await control.getByRole('option', { name: op.option, exact: true }).count() !== 1)
                    return bad('precondition');
                await control.selectOption({ label: op.option }, { timeout: remaining() });
                if (await control.locator('option:checked').textContent({ timeout: remaining() }) !== op.option)
                    return bad('selection');
                for (const a of p.assertions.filter(x => x.stepId === op.stepId)) {
                    remaining();
                    const target = page.getByLabel(a.label, { exact: true });
                    if (await target.count() !== 1)
                        return bad('field');
                    const actual = a.kind === 'visible' ? await target.isVisible() : a.kind === 'enabled' ? await target.isEnabled() : (await target.getAttribute('required', { timeout: remaining() })) !== null;
                    assertions.push({ ...a, actual, passed: actual === a.expected, observedAt: new Date().toISOString() });
                }
            }
            if (violations || page.url() !== url || assertions.length !== p.assertions.length)
                return bad('incomplete');
            remaining();
            const result = { ...(message.catalogReview ? { catalogReviewDigest: dispatchHash(canonicalJson(message.catalogReview)) } : {}), runId: spec.runId, mode: spec.mode, caseId: message.caseId, caseVersion: p.caseVersion, planDigest: message.planDigest,
                executorDigest: executor.executorDigest, contextDigest: spec.contextDigest, evidencePolicyDigest: spec.evidencePolicyDigest, startedAt: new Date(start).toISOString(),
                finishedAt: new Date().toISOString(), browserVersion, viewport, assertions, networkRequests: 0, productionTrustEstablished: false };
            results.set(result, dispatchHash(canonicalJson(result)));
            return result;
        }
        finally {
            if (timer)
                clearTimeout(timer);
            await browser.close();
        }
    }
    finally {
        await rm(dir, { recursive: true, force: true });
    }
}
