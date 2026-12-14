import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { compileEfficientWeb } from '../generation/efficient-web.js';
function exact(x, fields) {
    if (!x || typeof x !== 'object' || Object.getPrototypeOf(x) !== Object.prototype)
        return false;
    const keys = fields.split(' ');
    return Reflect.ownKeys(x).length === keys.length && keys.every(k => {
        const d = Object.getOwnPropertyDescriptor(x, k);
        return d?.enumerable && Object.hasOwn(d, 'value');
    });
}
const deny = () => { throw Error('invalid-efficient-web-observation'); };
const digest = (v) => typeof v === 'string' && /^sha256:[0-9a-f]{64}$/u.test(v);
/** 仅做结构核验。宿主传入的摘要不是签名，布尔值不能代替原生实际值或授权证据。 */
export function projectEfficientWebObservation(input, outcome, binding) {
    const { plan, planDigest, scriptDigest, assertions } = compileEfficientWeb(input);
    if (!exact(binding, 'planDigest admissionDigest executorDigest') || binding.planDigest !== planDigest ||
        !digest(binding.admissionDigest) || !digest(binding.executorDigest))
        return deny();
    if (!exact(outcome, 'status planDigest completed observed remaining modelCalls formalReady nativeRun evidenceCount intervention') ||
        outcome.planDigest !== planDigest || outcome.modelCalls !== 0 || outcome.formalReady !== false ||
        outcome.nativeRun !== null || outcome.evidenceCount !== 0)
        return deny();
    const { status, completed, observed, remaining, intervention } = outcome;
    if (typeof completed !== 'number' || !Number.isInteger(completed) || completed < 0 || completed > plan.steps.length ||
        remaining !== plan.steps.length - completed || !Array.isArray(observed) ||
        Object.getPrototypeOf(observed) !== Array.prototype || observed.length !== assertions.filter(a => a.step <= completed).length ||
        Reflect.ownKeys(observed).length !== observed.length + 1)
        return deny();
    if (status === 'Passed') {
        if (remaining !== 0 || intervention !== null)
            return deny();
    }
    else if (status === 'Unknown') {
        if (!remaining || intervention !== 'reconcile-before-retry')
            return deny();
    }
    else if (status === 'Failed') {
        if (!assertions.some(a => a.step === completed) || intervention !== 'review-failure')
            return deny();
    }
    else
        return deny();
    for (let i = 0; i < observed.length; i++) {
        const d = Object.getOwnPropertyDescriptor(observed, i);
        if (!d?.enumerable || !Object.hasOwn(d, 'value') || d.value !== (status !== 'Failed' || i !== observed.length - 1))
            return deny();
    }
    const steps = plan.steps.map((s, i) => {
        const step = i + 1;
        if (i >= completed)
            return { step, op: s.op, status: status === 'Failed' ? 'Blocked' : i === completed ? 'Indeterminate' : 'NotRun' };
        return { step, op: s.op, status: !('source' in s) ? 'Completed' : status === 'Failed' && step === completed ? 'Failed' : 'Passed' };
    });
    const criteria = assertions.map(a => ({ ...a, status: steps[a.step - 1].status }));
    const count = (value) => criteria.filter(a => a.status === value).length;
    const counts = { total: criteria.length, passed: count('Passed'), failed: count('Failed'),
        indeterminate: count('Indeterminate'), blocked: count('Blocked'), notRun: count('NotRun') };
    // Reporter 无法表达未执行的尾部，因此仅映射已完成前缀；完整缺口始终保留在 steps。
    const reportSteps = steps.slice(0, completed).map(({ step, op, status: state }) => ({
        title: '步骤 ' + step + ' ' + op, category: 'test.step',
        steps: state === 'Completed' ? [] : [{ title: '步骤 ' + step + ' 独立预期匹配', category: 'expect', steps: [],
                ...(state === 'Failed' ? { error: '独立预期未匹配' } : {}) }],
    }));
    const reportStatus = status === 'Unknown' ? 'interrupted' : status === 'Failed' ? 'failed' : 'passed';
    const projection = { caseId: plan.caseId, planDigest, scriptDigest, admissionDigest: binding.admissionDigest,
        executorDigest: binding.executorDigest, status, completed, remaining, steps, criteria, counts, intervention, reportSteps, reportStatus, modelCalls: 0,
        formalReady: false, evidenceEligible: false, nativeRun: null, evidenceCount: 0 };
    return { ...projection, observationDigest: 'sha256:' + createHash('sha256').update('efficient-web-observation:v1\0' + canonicalJson(projection)).digest('hex') };
}
