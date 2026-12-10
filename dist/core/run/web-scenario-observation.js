import { parseAssetBytes } from '../assets/parse.js';
import { canonicalJson } from '../assets/digest.js';
const deny = () => { throw Error('invalid-web-scenario-observation'); };
function fields(input, required, optional = []) {
    if (!input || typeof input !== 'object' || Array.isArray(input) || !required.every(k => Object.hasOwn(input, k)) ||
        Object.keys(input).some(k => !required.includes(k) && !optional.includes(k)))
        return deny();
    return input;
}
/** 核对同一已审计划和视口的原始观测，转接已有记录转换器。不自行声明采证或正式门禁通过。 */
export function projectWebScenarioObservation(bytes, review, viewport, timing) {
    if (bytes.length < 1 || bytes.length > 64 * 1024 || !review.viewports.some(v => v.width === viewport.width && v.height === viewport.height) ||
        !Number.isFinite(Date.parse(timing.startTime)) || !Number.isSafeInteger(timing.duration) || timing.duration < 0 || timing.duration > 90000)
        return deny();
    const p = parseAssetBytes(bytes, 'scenario-observation.json', 'json');
    if (!p.ok)
        return deny();
    const r = fields(p.value, ['version', 'planDigest', 'reviewDigest', 'viewport', 'outcome', 'steps'], ['error']);
    const v = fields(r['viewport'], ['width', 'height']);
    const rows = r['steps'];
    const error = r['error'];
    if (r['version'] !== 1 || r['planDigest'] !== review.planDigest || r['reviewDigest'] !== review.reviewDigest ||
        v['width'] !== viewport.width || v['height'] !== viewport.height || !Array.isArray(rows) || rows.length !== review.operations.length ||
        (error !== undefined && !(typeof error === 'string' && ['browser-error', 'request-denied', 'cleanup-error', 'cancelled'].includes(error))))
        return deny();
    const steps = [];
    let terminal;
    for (const [i, raw] of rows.entries()) {
        const op = review.operations[i];
        const row = fields(raw, ['step', 'op', 'status'], ['outcome', 'layout']);
        const status = row['status'], outcome = row['outcome'], layout = row['layout'];
        if (row['step'] !== i + 1 || row['op'] !== op.op)
            return deny();
        if (status === 'not-run') {
            if (outcome !== undefined || layout !== undefined)
                return deny();
            terminal ??= 'not-run';
            continue;
        }
        if (terminal)
            return deny();
        if (status !== 'passed' && status !== 'failed' && status !== 'indeterminate')
            return deny();
        const assert = op.op === 'expect-value' || op.op === 'expect-text' || op.op === 'expect-no-horizontal-overflow';
        let message = '断言不满足';
        let expected = '批准的断言成立';
        if (status === 'indeterminate' && outcome === 'blocked') {
            if (error === undefined || layout !== undefined)
                return deny();
            message = '受信工作器未能完成观察';
        }
        else if (op.op === 'expect-no-horizontal-overflow') {
            if (outcome !== undefined)
                return deny();
            const watch = fields(layout, ['kind', 'status'], ['maxOverflowPx', 'viewportWidth', 'scrollWidth', 'overflowPx', 'reason']);
            if (watch['kind'] !== 'page-horizontal-overflow' || watch['status'] !== status)
                return deny();
            const reported = watch['maxOverflowPx'];
            if (status === 'indeterminate') {
                const reason = watch['reason'];
                if (reported !== op.toleranceCssPx && !(reason === 'binding-mismatch' && reported === undefined))
                    return deny();
                if (typeof reason !== 'string' || !['binding-mismatch', 'unobservable', 'out-of-range'].includes(reason) ||
                    Object.keys(watch).length !== (reported === undefined ? 3 : 4))
                    return deny();
            }
            else {
                const width = watch['viewportWidth'], scroll = watch['scrollWidth'], delta = watch['overflowPx'];
                if (Object.keys(watch).length !== 6 || reported !== op.toleranceCssPx || width !== viewport.width || typeof scroll !== 'number' ||
                    !Number.isInteger(scroll) || scroll < viewport.width || scroll > 65535 || delta !== scroll - viewport.width ||
                    (status === 'passed') !== (scroll - viewport.width <= op.toleranceCssPx))
                    return deny();
                expected = '整页横向溢出不超过 ' + String(op.toleranceCssPx) + ' CSS 像素';
                message = '整页实际横向溢出 ' + String(delta) + ' CSS 像素，批准容差 ' + String(op.toleranceCssPx);
            }
        }
        else if (assert) {
            if (layout !== undefined || !(status === 'passed' && outcome === 'match' || status === 'failed' && outcome === 'mismatch'))
                return deny();
            if (op.op !== 'expect-value' && op.op !== 'expect-text')
                return deny();
            expected = '等于已审核值：' + op.value;
            message = '不匹配；实际值未获准采集';
        }
        else if (status !== 'passed' || layout !== undefined || outcome !== undefined)
            return deny();
        if (status !== 'passed')
            terminal = status;
        steps.push({ title: '场景步骤 ' + String(i + 1) + '：' + op.op, category: 'test.step',
            ...(status === 'indeterminate' ? { error: '不可判定' } : {}),
            steps: assert && status !== 'indeterminate' ? [{ title: expected, category: 'expect', steps: [], ...(status === 'failed' ? { error: message } : {}) }] : [] });
    }
    const overall = r['outcome'];
    if (overall !== 'passed' && overall !== 'failed' && overall !== 'indeterminate')
        return deny();
    if (error !== undefined) {
        if (overall !== 'indeterminate')
            return deny();
    }
    else if ((terminal ?? 'passed') !== overall)
        return deny();
    // 不用断言失败冒充异常，也不给不可判定的工程运行生成候选缺陷。
    const report = { retry: 0, startTime: timing.startTime, duration: timing.duration,
        status: overall === 'passed' ? 'passed' : overall === 'failed' ? 'failed' : 'interrupted',
        errors: overall === 'passed' ? [] : [overall === 'failed' ? '断言不满足' : '观察不可判定'],
        attachments: [], stdout: '', stderr: '', steps, annotations: [] };
    return { report, body: canonicalJson(r) + '\n', outcome: overall };
}
