import { createHash } from 'node:crypto';
import { canonicalJson } from '../../core/assets/index.js';
import { preflightFormalUi } from '../../core/ui-reference/formal-preflight.js';
import { isJointPersonnelMode } from '../../core/ui-reference/personnel-scenario.js';
import { ownedPersonnelScenarioBytes } from '../../adapters/playwright/personnel-joint-fixture.js';
import { reviewedFixtureBytes } from '../../adapters/playwright/reviewed-dispatch-assets.js';
import { withFixedDocument } from '../../adapters/playwright/synthetic-fixed-document.js';
import { observeOwnedPersonnelMetrics } from '../../adapters/playwright/formal-ui-metrics.js';
import { consumeFormalUiPermit } from './formal-ui-permit.js';
const collected = new WeakSet();
export const isCollectedFormalUiNative = (value) => collected.has(value);
/** 只运行仓内固化的第一方页面；失败不重试、不回退到无 Chromium 原生沙箱模式。 */
export async function collectFormalUiNative(input, scope, trust, signatures, onConsumed) {
    // 等待预留、浏览器及上下文创建期间不能从调用者对象中重新读取或替换授权计划。
    input = { ...input, original: Buffer.from(input.original), caseBytes: Buffer.from(input.caseBytes), planBytes: Buffer.from(input.planBytes), trusted: { ...input.trusted }, reference: structuredClone(input.reference) };
    scope = { ...scope };
    trust = { ...trust };
    signatures = { ...signatures };
    const p = preflightFormalUi(input), m = p.mode;
    const bytes = isJointPersonnelMode(m) ? ownedPersonnelScenarioBytes(m) : reviewedFixtureBytes(m, 'synthetic-personnel-search');
    if (p.pins.targetDigest !== 'sha256:' + createHash('sha256').update(bytes).digest('hex'))
        throw Error('formal-ui-target-bytes');
    const deadline = consumeFormalUiPermit(input, scope, trust, signatures), startedAt = new Date().toISOString();
    await onConsumed?.();
    if (Date.now() >= deadline)
        throw Error('formal-ui-permit-expired');
    const signal = AbortSignal.timeout(Math.max(1, deadline - Date.now()));
    const result = await withFixedDocument(bytes, signal, async (page, version, view, boundary) => {
        const metrics = await observeOwnedPersonnelMetrics(page, input, boundary);
        const render = { ...p.context.render, width: view.width, height: view.height, dpr: view.dpr, browser: 'chromium-' + version };
        const observed = Buffer.from(canonicalJson({ protocol: 'ui-fidelity-observation/v1', runId: scope.runId, context: { ...p.context, render },
            values: metrics.observed.map(({ actualId, metric, actual }) => ({ actualId, metric, actual })) }));
        if (observed.length > 32768)
            throw Error('formal-ui-evidence-budget');
        return { observed, browserVersion: version };
    }, { width: p.context.render.width, height: p.context.render.height });
    signal.throwIfAborted();
    const fact = { ...result, startedAt, finishedAt: new Date().toISOString() };
    collected.add(fact);
    return fact;
}
