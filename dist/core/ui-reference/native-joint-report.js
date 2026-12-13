import { canonicalJson } from '../assets/index.js';
import { csvCell } from '../table-results/index.js';
import { writeResultWorkbookSheets } from '../table-results/xlsx.js';
const escapeHtml = (x) => String(x).replace(/[&<>"']/gu, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
/** 仅渲染受信回读链产生的结论。不得从普通 JSON 解码此参数以证明原生结果。 */
export function renderNativeJointAssessment(assessment, format) {
    const { context: c, gate: g, rows } = assessment;
    const v = { kind: 'native-joint-assessment', scope: 'trusted-synthetic-engineering', ...assessment,
        productionTrustEstablished: false, updatesHistoricalGates: false, replayAllowed: false };
    if (format === 'json')
        return Buffer.from(canonicalJson(v) + '\n');
    const sheets = [
        { name: '联合结论', rows: [
                ['批次', '项目', '应用', '环境', '角色', '页面', '状态', '构建摘要', '目标摘要', '浏览器', '宽', '高', 'DPR', '业务门禁', 'UI 门禁', '联合门禁', '审核清单摘要'],
                [v.batchId, c.project, c.application, c.environment, c.actorRole, c.page, c.state, c.buildDigest, c.targetDigest, c.browser, c.width, c.height, c.dpr, g.business, g.ui, g.combined, v.admissionDigest],
            ] },
        { name: '原生子运行', rows: [
                ['类型', '用例', '版本', '预留 Run', '已核实 Run', '执行状态', '子门禁', '原因', '必要断言数', '证据数', '用例摘要', '计划摘要', '原生记录摘要'],
                ...rows.map(r => [r.lane, r.caseId, r.caseVersion, r.expectedRunId, r.nativeRunId ?? '', r.status, r.gate, r.reason,
                    r.requiredAssertions, r.evidenceCount, r.assetDigest, r.planDigest, r.nativeDigest ?? '']),
            ] },
        { name: '必要断言', rows: [
                ['类型', '用例', '已核实 Run', '断言', '状态', '指标', '预期', '实际', '差异', '容差', '单位', '证据', '证据摘要'],
                ...rows.flatMap(r => r.assertions.map(a => [r.lane, r.caseId, r.nativeRunId ?? '', a.id, a.status, a.detail?.kind ?? '', a.detail?.expected ?? '', a.detail?.actual ?? '', a.detail?.delta ?? '', a.detail?.tolerance ?? '', a.detail?.unit ?? '', a.evidenceId ?? '', a.evidenceDigest ?? ''])),
            ] },
    ];
    if (format === 'xlsx')
        return writeResultWorkbookSheets(sheets);
    if (format === 'csv')
        return Buffer.from('\uFEFF' + sheets.flatMap(s => [[s.name], ...s.rows]).map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n');
    if (format !== 'html')
        throw new Error('正式联合报告格式不支持');
    return Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>同源联合门禁</title>' +
        '<h1>同源原生联合回读</h1><p>仅受信合成工程；回读不更改历史门禁或重放任务。</p>' +
        sheets.map(s => '<h2>' + s.name + '</h2><table>' + s.rows.map((row, i) => '<tr>' + row.map(x => i === 0 ? '<th>' + escapeHtml(x) + '</th>' : '<td>' + escapeHtml(x) + '</td>').join('') + '</tr>').join('') + '</table>').join('') + '</html>\n');
}
