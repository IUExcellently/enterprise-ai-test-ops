import { canonicalJson, isValidAssetId, parseAssetBytes } from '../assets/index.js';
import { validateReviewedBatchReport, reviewedBatchReportTables } from '../table-batch-results/reviewed-dispatch-report.js';
import { digestTableBytes } from '../table-intake/review.js';
import { csvCell } from '../table-results/index.js';
import { writeResultWorkbookSheets } from '../table-results/xlsx.js';
const deny = () => { throw Error('joint-evidence-report-rejected'); };
const sha = (x) => typeof x === 'string' && /^sha256:[a-f0-9]{64}$/u.test(x);
const text = (x) => typeof x === 'string' && x.length > 0 && x.length <= 240 && Array.from(x).every(c => c.charCodeAt(0) >= 32 && c.charCodeAt(0) !== 127);
// 数据来自报告，不作为任何命令、路径或浏览器参数。
const obj = (x) => x && typeof x === 'object' && !Array.isArray(x) ? x : deny();
const field = (x) => x === null || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)) || text(x);
const ftext = (x) => x === null ? '' : text(x) ? x : typeof x === 'boolean' || typeof x === 'number' ? String(x) : deny();
const parse = (bytes, expected) => {
    if (!sha(expected) || digestTableBytes(bytes) !== expected)
        return deny();
    const v = parseAssetBytes(bytes, 'joint-evidence-input.json', 'json');
    return v.ok ? v.value : deny();
};
export function prepareJointEvidenceReport(nativeBytes, uiBytes, pins) {
    if (!/^[A-Za-z0-9._-]{1,96}$/u.test(pins.reviewerId))
        return deny();
    const native = validateReviewedBatchReport(parse(nativeBytes, pins.nativeDigest));
    const ui = obj(parse(uiBytes, pins.uiDigest)), c = obj(ui.comparison), o = obj(ui.observation), r = obj(obj(o.context).render);
    if (ui.version !== 1 || ui.kind !== 'synthetic-ui-fidelity-report' || ui.formalGate !== false || ui.nativeRunStore !== false || c.formalGate !== false ||
        c.referenceReview !== 'approved' || !['passed', 'failed', 'indeterminate'].includes(String(c.status)) ||
        typeof ui.observationSessionId !== 'string' || !isValidAssetId('TestRun', ui.observationSessionId) || ui.observationSessionId !== o.runId ||
        o.protocol !== 'ui-fidelity-observation/v1' || o.runId !== c.runId || !sha(ui.actualSourceDigest) || !sha(c.referenceDigest) || !sha(c.evidenceDigest) ||
        !text(c.referenceRevision) || !text(c.referenceId) || !text(r.browser) || !text(r.state) || !text(r.language) ||
        !['normal', 'fault', 'recovery'].includes(String(ui.mode)) || !['desktop', 'tablet', 'mobile'].includes(String(ui.viewport)) ||
        !Array.isArray(c.findings) || !c.findings.length || c.findings.length > 1000 || !Array.isArray(o.values) || o.values.length > 2000 ||
        digestTableBytes(Buffer.from(canonicalJson(o))) !== c.evidenceDigest)
        return deny();
    const dims = { desktop: [1440, 900], tablet: [768, 1024], mobile: [390, 844] }[String(ui.viewport)];
    if (!dims || r.width !== dims[0] || r.height !== dims[1] || r.dpr !== 1)
        return deny();
    const observations = new Map();
    for (const value of o.values) {
        const x = obj(value);
        if (!text(x.actualId) || !text(x.metric) || !field(x.actual) || x.actual === null)
            return deny();
        const key = JSON.stringify([x.actualId, x.metric]);
        if (observations.has(key))
            return deny();
        observations.set(key, x.actual);
    }
    const findings = c.findings.map((value) => {
        const f = obj(value);
        if (!text(f.component) || !text(f.actualId) || !text(f.metric) || !text(f.unit) || !text(f.severity) ||
            !['matched', 'different', 'indeterminate'].includes(String(f.outcome)) || typeof f.reviewRequired !== 'boolean' ||
            !field(f.expected) || f.expected === null || !field(f.actual) || typeof f.tolerance !== 'number' || !Number.isFinite(f.tolerance) || f.tolerance < 0)
            return deny();
        if (f.outcome !== 'indeterminate') {
            const observed = observations.get(JSON.stringify([f.actualId, f.metric]));
            if (observed !== f.actual || f.reviewRequired)
                return deny();
            const matches = typeof f.actual === 'number' && typeof f.expected === 'number' ? Math.abs(f.actual - f.expected) <= f.tolerance : f.actual === f.expected;
            if (f.outcome !== (matches ? 'matched' : 'different'))
                return deny();
        }
        else if (!f.reviewRequired || f.actual !== null)
            return deny();
        return { component: f.component, actualId: f.actualId, metric: f.metric, expected: ftext(f.expected), actual: ftext(f.actual),
            tolerance: f.tolerance, unit: f.unit, severity: f.severity, outcome: String(f.outcome), reviewRequired: f.reviewRequired };
    });
    if (c.status === 'passed' && findings.some(f => f.outcome !== 'matched') || c.status === 'failed' && !findings.some(f => f.outcome === 'different') ||
        c.status === 'indeterminate' && findings.some(f => f.outcome === 'different'))
        return deny();
    const groups = new Map();
    for (const f of findings)
        if (f.outcome === 'different' && (f.severity === 'major' || f.severity === 'critical')) {
            const metrics = groups.get(f.component) ?? [];
            metrics.push(f.metric);
            groups.set(f.component, metrics);
        }
    const candidates = [...groups].map(([component, metrics]) => ({ component, metrics, state: 'candidate-needs-review' }));
    const summary = { source: 'separate-engineering-ui', status: String(c.status), scope: String(ui.mode), viewport: String(ui.viewport), width: dims[0], height: dims[1],
        browser: r.browser, language: r.language, state: r.state, referenceRevision: c.referenceRevision, referenceId: c.referenceId, referenceDigest: c.referenceDigest,
        observationDigest: c.evidenceDigest, observationSessionId: ui.observationSessionId, actualSourceDigest: ui.actualSourceDigest };
    const link = { purpose: 'testops:joint-evidence-presentation:v1', nativeReportDigest: pins.nativeDigest, uiReportDigest: pins.uiDigest,
        reviewerId: pins.reviewerId, nativeBatchId: native.batchId, nativeLedgerHead: native.ledgerHead, referenceDigest: summary.referenceDigest,
        uiObservationSessionId: summary.observationSessionId, sameTargetProven: false };
    const report = { kind: 'joint-synthetic-evidence-report', version: 1, link, native, ui: { ...summary, findings, candidates },
        gate: { nativeRecordedOutcome: native.gate, uiFormalOutcome: 'not-run', combinedFormalOutcome: 'not-computed' } };
    return { report, signingBytes: Buffer.from(canonicalJson(link)) };
}
const safe = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
export function renderJointEvidenceReport(report, format) {
    if (format === 'json')
        return Buffer.from(canonicalJson(report) + '\n');
    const tb = reviewedBatchReportTables(report.native), u = report.ui;
    const sections = [
        { name: '业务与 UI 分离说明', rows: [['业务门禁（原记录）', 'UI 工程状态', 'UI 正式门禁', '联合正式门禁'], [report.gate.nativeRecordedOutcome, u.status, '未运行', '未计算'], ['参考版本', 'UI 证据摘要', '业务摘要', 'UI 报告摘要'], [u.referenceRevision, u.observationDigest, report.link.nativeReportDigest, report.link.uiReportDigest]] },
        { name: '业务批次', rows: tb.overview }, { name: '业务用例', rows: tb.cases }, { name: '业务断言', rows: tb.assertions },
        { name: 'UI 工程差异', rows: [['视口', '组件', '实际元素', '指标', '参考', '实际', '容差', '单位', '严重度', '状态', '人工复核'],
                ...u.findings.map(f => [u.viewport, f.component, f.actualId, f.metric, f.expected, f.actual, f.tolerance, f.unit, f.severity, f.outcome, f.reviewRequired ? '是' : '否'])] },
        { name: 'UI 候选缺陷', rows: [['组件', '涉及指标', '状态'], ...u.candidates.map(c => [c.component, c.metrics.join('；'), c.state])] }
    ];
    if (format === 'xlsx')
        return writeResultWorkbookSheets(sections);
    if (format === 'csv')
        return Buffer.from('\uFEFF' + sections.flatMap(s => [[s.name], ...s.rows]).map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n');
    return Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>联合工程报告</title><h1>联合查看</h1><p>独立展示，不证明同一目标、同一运行或正式 UI 门禁。</p>' +
        sections.map(t => '<h2>' + t.name + '</h2><table>' + t.rows.map(r => '<tr>' + r.map(s => '<td>' + safe(s) + '</td>').join('') + '</tr>').join('') + '</table>').join('') + '</html>');
}
