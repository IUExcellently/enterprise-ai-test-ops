import { writeResultWorkbook } from './xlsx.js';
// 仅将受审原表、正式运行和固定快照关联；人工报告不能补充缺失事实。
import { indexAssets } from '../assets/index.js';
import { assess, safeText } from '../assessment/model.js';
import { getTableReviewLink, parseIntakeManifest, tableCoverage, validateTableCase } from '../table-intake/review.js';
export function csvCell(value) {
    const raw = String(value);
    // Excel 即使面对带引号的字段也可能解释公式。保留原始内容，只增加文本前缀。
    const text = /^[\s\p{Cc}\p{Cf}=+@\-＝＋＠－]/u.test(raw) ? "'" + raw : raw;
    return '"' + text.replaceAll('"', '""') + '"';
}
const reject = () => { throw new Error('invalid-table-result-binding'); };
function prepareTableResultRows(scan, manifestBytes) {
    const m = parseIntakeManifest(manifestBytes);
    const model = assess(scan);
    if (!model.valid)
        return reject();
    const docs = indexAssets(scan).documents;
    const runs = docs.map(x => x.document).filter(x => x.kind === 'TestRun');
    const run = runs[0];
    if (runs.length !== 1 || !run || run.purpose !== 'formal' || (run.state !== 'completed' && run.state !== 'aborted'))
        return reject();
    const output = [['原表SHA256', '工作表', '原行', '原用例编号', '模块', '用例标题', '原始步骤', '原始预期', '授权范围', '停止条件', '排除动作', '范围内步骤', '范围外步骤', '正式用例', '固定版本', '清单摘要', '脚本摘要', '审核配置摘要', 'Run ID', '配置', '浏览器', '视口', '执行记录', '开始时间', '结束时间', '记录状态', '末次范围断言结论', '必需断言', '通过', '失败', '缺失', '重复', '越界', '实际观测与原因', '候选缺陷', '证据ID', '门禁', '门禁阻断原因', '正式运行状态', '运行中止原因', '全运行表格证据门禁', '回归关联']];
    for (const row of model.rows) {
        const pin = run.plan.find(p => p.testCase.id === row.caseId)?.testCase;
        const snapshot = docs.find(d => d.document.kind === 'TestCase' && d.document.id === row.caseId && d.digest === pin?.digest);
        const c = snapshot?.document;
        const source = m.cases.find(x => x.caseId === row.caseId);
        if (!pin || !source || c?.kind !== 'TestCase' || c.version !== pin.version || c.review.status !== 'approved')
            return reject();
        const review = getTableReviewLink(c);
        const keys = validateTableCase(c, source);
        const scripts = run.execution?.scripts?.filter(s => s.path === c.automation?.entry);
        if (!review || review.manifestDigest !== m.digest || scripts?.length !== 1 ||
            scripts[0]?.digest !== review.scriptDigest ||
            !run.execution?.scripts?.some(s => s.path !== c.automation?.entry && s.digest === review.configDigest) || keys.length !== review.requiredAssertions.length ||
            keys.some(k => !review.requiredAssertions.includes(k)))
            return reject();
        const config = run.configurations.find(x => x.id === row.configuration);
        if (!config)
            return reject();
        const e = docs.find(x => row.executionId && x.document.id === row.executionId)?.document;
        if (e && (e.kind !== 'ExecutionRecord' || e.testCase.digest !== pin.digest || e.run.id !== run.id ||
            e.configuration !== row.configuration))
            return reject();
        const coverage = tableCoverage(keys, e);
        const observations = e?.attempts.flatMap(a => [
            ...(a.reason ? [safeText(a.reason.message)] : []), ...(a.error ? [safeText(a.error.message)] : []),
            ...a.steps.flatMap(s => (s.assertions ?? []).filter(x => keys.includes(x.description))
                .map(x => '#' + a.number + ' ' + x.description + ' ' + (x.passed ? '通过' : '失败') + '；预期：' + safeText(x.expected) + '；实际：' + safeText(x.actual))),
        ]) ?? [];
        const conclusion = coverage.failed ? '有失败断言' : coverage.missing || coverage.duplicate || coverage.foreign ?
            '不可判定' : row.status === 'Passed' && coverage.passed === keys.length ? '范围内通过' : '不可认定通过';
        output.push([m.source.sha256, m.source.sheet, source.row, source.original.caseId ?? '', source.original.module ?? '',
            source.original.title, source.original.steps, source.original.expected, m.scope.description, m.scope.stopCondition,
            m.scope.excludedActions.join('\n'), source.steps.filter(s => s.scope === 'in-scope').map(s => s.action).join('\n'),
            source.steps.filter(s => s.scope === 'out-of-scope').map(s => s.action).join('\n'), c.id, c.version, m.digest, review.scriptDigest,
            review.configDigest, run.id, config.id, [config.browser?.name, config.browser?.version].filter(Boolean).join(' ') || '未记录', config.viewport ? config.viewport.width + '×' + config.viewport.height : '未记录',
            row.executionId ?? '', e?.startedAt ?? '', e?.finishedAt ?? '', row.status, conclusion, keys.join('\n'), coverage.passed, coverage.failed, coverage.missing,
            coverage.duplicate, coverage.foreign, [...(e?.reason ? [safeText(e.reason.message)] : []), ...observations].join('\n'),
            model.candidates.filter(x => x.executionId === row.executionId).map(x => x.id).join('\n'), row.evidence.map(x => x.id).join('\n'),
            model.gate.outcome, model.gate.reasons.join('\n'), run.state, run.abortReason ? safeText(run.abortReason.message) : '',
            model.gate.checks.find(x => x.id === 'run:table-evidence')?.outcome ?? '未评定', '未核验跨轮关联']);
    }
    return output;
}
export function renderTableResultsXlsx(scan, manifestBytes) {
    return writeResultWorkbook(prepareTableResultRows(scan, manifestBytes));
}
export function renderTableResults(scan, manifestBytes) {
    return '\uFEFF' + prepareTableResultRows(scan, manifestBytes).map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
