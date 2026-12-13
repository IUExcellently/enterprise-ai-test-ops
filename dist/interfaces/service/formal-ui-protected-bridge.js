import { createHash } from 'node:crypto';
import { canonicalJson } from '../../core/assets/index.js';
import { preflightFormalUi } from '../../core/ui-reference/formal-preflight.js';
import { runProtectedBrowserTask } from '../../adapters/browser-worker/protected-browser-task.js';
import { createLinuxProtectedTaskHost } from '../../adapters/browser-worker/linux-protected-host.js';
/** 只接受受信宿主的进程内登记，不属于消费者 CLI 或正式 RunStore 入口。 */
export async function observeProtectedUiBeforeFormal(registration, source, signal) {
    signal.throwIfAborted();
    const inputs = { ...source, planBytes: Buffer.from(source.planBytes), original: Buffer.from(source.original),
        caseBytes: Buffer.from(source.caseBytes), reference: structuredClone(source.reference), trusted: { ...source.trusted } };
    const task = Object.freeze({ ...registration.task }), plan = preflightFormalUi(inputs);
    const deny = () => { throw Error('protected-ui-bridge-denied'); };
    if (plan.targetId !== task.target || plan.pins.planDigest !== task.plan || plan.pins.evidencePolicyDigest !== task.policy ||
        plan.context.render.browser !== 'chromium-' + registration.browserVersion)
        return deny();
    let admitted = false;
    const sample = await runProtectedBrowserTask(createLinuxProtectedTaskHost({ ...registration, task }), task, inputs, signal, () => {
        if (admitted)
            return deny();
        admitted = true;
    });
    signal.throwIfAborted();
    if (!admitted || sample.task !== task.task || sample.targetDigest !== plan.pins.targetDigest || sample.observed.length !== plan.assertions.length)
        return deny();
    const values = sample.observed.map((v, i) => {
        const a = plan.assertions[i];
        if (v.metric !== a.metric || v.actualId !== a.actualId || v.id !== a.id || v.stepId !== a.stepId ||
            v.unit !== 'css-px' || !Number.isFinite(v.actual) || v.actual < 0)
            return deny();
        return { metric: v.metric, actualId: v.actualId, actual: v.actual };
    });
    // 非正式工程观测既不伪造 Run ID，也不能被旧原生采集器的私有来源标记接纳。
    const body = Buffer.from(canonicalJson({ context: plan.context, values }));
    if (body.length > 32768)
        return deny();
    return { kind: 'protected-ui-engineering-sample', task: task.task, planDigest: task.plan, targetDigest: sample.targetDigest,
        render: plan.context.render, values, sampleDigest: 'sha256:' + createHash('sha256').update(body).digest('hex'),
        nativeRun: null, consumedPermit: false, evidenceCount: 0 };
}
