import { createHash, verify } from 'node:crypto';
import { canonicalJson, isValidAssetId, parseAssetBytes } from '../assets/index.js';
import { digestUiReference } from './index.js';
const sources = ['figma', 'static-document', 'screenshot', 'reviewed-page', 'component-spec'];
const units = {
    x: 'css-px', y: 'css-px', width: 'css-px', height: 'css-px', gap: 'css-px', padding: 'css-px', margin: 'css-px',
    'padding-top': 'css-px', 'padding-right': 'css-px', 'padding-bottom': 'css-px', 'padding-left': 'css-px',
    'margin-top': 'css-px', 'margin-right': 'css-px', 'margin-bottom': 'css-px', 'margin-left': 'css-px',
    'radius-top-left': 'css-px', 'radius-top-right': 'css-px', 'radius-bottom-left': 'css-px', 'radius-bottom-right': 'css-px',
    'border-top': 'exact', 'border-right': 'exact', 'border-bottom': 'exact', 'border-left': 'exact',
    display: 'exact', 'row-gap': 'css-px', 'column-gap': 'css-px',
    'font-family': 'exact', 'font-size': 'css-px', 'font-weight': 'number', 'line-height': 'css-px', color: 'exact',
    background: 'exact', radius: 'css-px', border: 'exact', shadow: 'exact', alignment: 'exact', visibility: 'boolean',
    occlusion: 'boolean', 'out-of-viewport': 'boolean', overflow: 'css-px', truncation: 'boolean', breakpoint: 'exact', 'pixel-difference': 'pixels',
};
const check = (v) => { if (!v)
    throw Error('UI 参考资产、上下文或证据不匹配'); };
const name = (s) => typeof s === 'string' && s.length > 0 && s.length <= 160 && Array.from(s).every(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127);
const hash = (v) => 'sha256:' + createHash('sha256').update(v).digest('hex');
const digest = (s) => typeof s === 'string' && /^sha256:[a-f0-9]{64}$/u.test(s);
function context(c) {
    check(name(c.page) && name(c.scenario) && name(c.theme) && Number.isFinite(c.scale) && c.scale > 0);
    const rect = { x: 0, y: 0, width: 0, height: 0 };
    return [digestUiReference({ version: 1, context: c.render, targets: [{ id: 'context', rect, tolerance: rect }] }), c.page, c.scenario, c.scale, c.theme];
}
function valid(m, v) {
    if (!Object.hasOwn(units, m))
        return false;
    switch (units[m]) {
        case 'boolean': return typeof v === 'boolean';
        case 'exact': return name(v);
        case 'pixels': return typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
        default: return typeof v === 'number' && Number.isFinite(v);
    }
}
/** 摘要冻结来源、映射、容差和渲染上下文；这里只核对来源字节，不自动批准。 */
export function digestUiFidelityReference(ref, original) {
    check(ref.protocol === 'ui-fidelity-reference/v1' && sources.includes(ref.kind) && name(ref.id) && name(ref.revision) && name(ref.sourceId));
    check(original.byteLength > 0 && hash(original) === ref.sourceDigest);
    context(ref.context);
    check(Array.isArray(ref.targets) && ref.targets.length > 0 && ref.targets.length <= 256);
    const seen = new Set(), actual = new Set();
    for (const t of ref.targets) {
        check(name(t.component) && name(t.actualId) && !seen.has(t.component) && ['reviewed-exact', 'ambiguous', 'unmapped'].includes(t.mapping));
        if (t.mapping === 'reviewed-exact') {
            check(!actual.has(t.actualId));
            actual.add(t.actualId);
        }
        seen.add(t.component);
        check(Array.isArray(t.rules) && t.rules.length > 0 && t.rules.length <= Object.keys(units).length);
        const metrics = new Set();
        for (const r of t.rules) {
            check(valid(r.metric, r.expected) && !metrics.has(r.metric) && ['info', 'minor', 'major', 'critical'].includes(r.severity));
            check(Number.isFinite(r.tolerance) && r.tolerance >= 0 && (typeof r.expected === 'number' || r.tolerance === 0));
            metrics.add(r.metric);
        }
    }
    return hash('testops:ui-reference:v1\0' + canonicalJson(ref));
}
/** 待签原文绑定来源、版本、规则和映射；签名密钥不由参考资产自行提供。 */
export function uiFidelityReviewBytes(referenceDigest, reviewer) {
    check(digest(referenceDigest) && name(reviewer));
    return Buffer.from('testops:ui-reference-approval:v1\0' + canonicalJson({ decision: 'approved', referenceDigest, reviewer }));
}
/** pins 由受信调用方独立提供；记录及原始结构化观测字节应由原生证据库读取。比较结果不授予证据采集或门禁放行。 */
export function compareUiFidelity(ref, original, pins, record, bytes, trustedReviewer) {
    const findings = [], reasons = [];
    let referenceReview = pins.review?.state === 'draft' ? 'draft' : 'unverified';
    try {
        check(digestUiFidelityReference(ref, original) === pins.referenceDigest);
        const review = pins.review;
        if (review.state !== 'approved')
            throw Error('参考仍为草案');
        check(trustedReviewer.type === 'public' && trustedReviewer.asymmetricKeyType === 'ed25519' && /^[A-Za-z0-9+/]{86}==$/u.test(review.signature));
        const signature = Buffer.from(review.signature, 'base64');
        check(signature.toString('base64') === review.signature && verify(null, uiFidelityReviewBytes(pins.referenceDigest, review.reviewer), trustedReviewer, signature));
        referenceReview = 'approved';
        check(record.kind === 'Evidence' && record.type === 'other' && record.mediaType === 'application/json');
        check(record.nature === 'raw' && isValidAssetId('TestRun', pins.runId) && record.run.id === pins.runId && isValidAssetId('Evidence', pins.evidenceId) && record.id === pins.evidenceId && digest(pins.evidenceDigest));
        check(bytes.byteLength > 0 && bytes.byteLength <= 1024 * 1024 && record.size === bytes.byteLength && record.digest === pins.evidenceDigest && hash(bytes) === record.digest);
        const parsed = parseAssetBytes(bytes, 'observation.json', 'json');
        if (!parsed.ok)
            throw Error('观测不是严格 JSON');
        const o = parsed.value;
        check(o.protocol === 'ui-fidelity-observation/v1' && o.runId === pins.runId && canonicalJson(context(o.context)) === canonicalJson(context(ref.context)));
        check(Array.isArray(o.values) && o.values.length <= 8192);
        const observed = new Map(), key = (id, m) => canonicalJson([id, m]);
        for (const v of o.values) {
            const k = key(v.actualId, v.metric);
            check(name(v.actualId) && valid(v.metric, v.actual) && !observed.has(k));
            observed.set(k, v.actual);
        }
        for (const t of ref.targets)
            for (const r of t.rules) {
                const actual = t.mapping === 'reviewed-exact' ? observed.get(key(t.actualId, r.metric)) ?? null : null;
                const delta = typeof actual === 'number' && typeof r.expected === 'number' ? actual - r.expected : null;
                const outcome = actual === null ? 'indeterminate' : (delta === null ? actual === r.expected : Math.abs(delta) <= r.tolerance) ? 'matched' : 'different';
                if (outcome === 'indeterminate')
                    reasons.push(t.component + '/' + r.metric + '：映射或观测不足，需人工确认');
                findings.push({ component: t.component, actualId: t.actualId, metric: r.metric, expected: r.expected, actual, delta, tolerance: r.tolerance,
                    unit: units[r.metric], severity: r.severity, mapping: t.mapping, reviewRequired: outcome === 'indeterminate', outcome });
            }
    }
    catch {
        reasons.push('审核摘要、来源、上下文、记录或实际观测未通过核对');
    }
    const status = findings.some(f => f.outcome === 'different') ? 'failed' : reasons.length ? 'indeterminate' : 'passed';
    return { status, findings, reasons, referenceReview, referenceRevision: ref.revision, referenceKind: ref.kind, referenceId: ref.id, referenceDigest: pins.referenceDigest, sourceId: ref.sourceId, sourceDigest: ref.sourceDigest,
        evidenceId: pins.evidenceId, evidenceDigest: pins.evidenceDigest, runId: pins.runId, formalGate: false };
}
