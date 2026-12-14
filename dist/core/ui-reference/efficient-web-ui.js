import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
import { compileEfficientWeb } from '../generation/efficient-web.js';
const reject = () => { throw Error('invalid-efficient-ui-binding'); };
const sha = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
function fields(input, keys) {
    if (!input || typeof input !== 'object' || Array.isArray(input))
        return reject();
    const proto = Object.getPrototypeOf(input);
    const list = keys.split(' ');
    if ((proto !== null && proto !== Object.prototype) || Reflect.ownKeys(input).length !== list.length ||
        !list.every(k => {
            const d = Object.getOwnPropertyDescriptor(input, k);
            return d?.enumerable && Object.hasOwn(d, 'value');
        }))
        return reject();
    return input;
}
function pixels(n, max = 65536) {
    if (typeof n !== 'number' || !Number.isFinite(n) || n < 0 || n > max)
        return reject();
    return n;
}
function dimensions(input) {
    const v = fields(input, 'width height dpr');
    const width = pixels(v.width, 16384), height = pixels(v.height, 16384), dpr = pixels(v.dpr, 8);
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || dpr < 0.25)
        return reject();
    return { width, height, dpr };
}
function metricName(v) {
    if (v === 'width' || v === 'height' || v === 'font-size' || v === 'padding-left' || v === 'padding-right')
        return v;
    return reject();
}
/** 单条独立 UED 数值引用；只读工程比对，摘要不代表签名、来源真实性或执行许可。 */
export function prepareEfficientUi(plan, ued, binding) {
    const b = fields(binding, 'planDigest step');
    const compiled = compileEfficientWeb(plan);
    if (b.planDigest !== compiled.planDigest || typeof b.step !== 'number' || !Number.isSafeInteger(b.step) || b.step < 1 ||
        !(ued instanceof Uint8Array) || !ued.length || ued.length > 65536)
        return reject();
    const s = compiled.plan.steps[b.step - 1];
    const bytes = Buffer.from(ued);
    if (!s || s.op !== 'expect-visible' || !s.expected || s.source !== 'UED' || s.digest !== sha(bytes))
        return reject();
    const parsed = parseAssetBytes(bytes, 'ued.json', 'json');
    if (!parsed.ok)
        return reject();
    const r = fields(parsed.value, 'ref target viewport metric expected tolerance');
    if (r.ref !== s.ref || canonicalJson(fields(r.target, 'by name')) !== canonicalJson(s.target))
        return reject();
    const metric = metricName(r.metric);
    const spec = { caseId: compiled.plan.caseId, planDigest: compiled.planDigest, step: b.step, source: s.source, ref: s.ref,
        sourceDigest: s.digest, target: s.target, viewport: dimensions(r.viewport), metric,
        collector: metric === 'width' || metric === 'height' ? 'bounding-client-rect' : 'computed-style',
        unit: 'css-px', expected: pixels(r.expected), tolerance: pixels(r.tolerance, 4) };
    return { ...spec, bindingDigest: sha('efficient-ui:v1\0' + canonicalJson(spec)),
        executionAuthorized: false, evidenceAuthorized: false, nativeRunId: null, formalGate: 'not-run' };
}
/** 调用方只提交同一步的脱敏读数；不可见、非唯一、未稳定时必须传 null，不复用旧读数。 */
export function compareEfficientUi(plan, ued, binding, observation) {
    const spec = prepareEfficientUi(plan, ued, binding);
    const o = fields(observation, 'bindingDigest viewport actual');
    if (o.bindingDigest !== spec.bindingDigest)
        return reject();
    const observedViewport = dimensions(o.viewport);
    const actual = o.actual === null ? null : pixels(o.actual);
    const comparable = canonicalJson(spec.viewport) === canonicalJson(observedViewport);
    const delta = !comparable || actual === null ? null : actual - spec.expected;
    return { ...spec, observedViewport, actual, delta,
        status: delta === null ? 'indeterminate' : Math.abs(delta) <= spec.tolerance ? 'match' : 'mismatch' };
}
