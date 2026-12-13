import { canonicalJson } from '../../core/assets/index.js';
import { assess } from '../../core/assessment/model.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { csvCell } from '../../core/table-results/index.js';
import { writeResultWorkbookSheets } from '../../core/table-results/xlsx.js';
const escape = (s) => String(s).replace(/[&<>"']/gu, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
/** 宿主从同一真实原生目录重新核验后才渲染；不接受消费端提交的 JSON 结果。 */
export function renderNativeApiReports(directory, runId, caseId) {
    const a = assess(scanAssetPath(directory));
    if (!a.valid || a.run.id !== runId || a.run.purpose !== 'formal' || a.run.state !== 'completed' || a.run.environment !== 'synthetic-loopback' ||
        a.rows.length !== 1 || a.rows[0]?.caseId !== caseId || a.rows[0].evidence.length !== 1 || a.rows[0].evidence[0]?.type !== 'other')
        throw Error('native-api-report-rejected');
    const row = a.rows[0], evidence = row.evidence[0];
    if (!evidence)
        throw Error('native-api-report-rejected');
    const tables = [
        { name: '运行', rows: [['Run', '用例', '版本', '执行状态', '质量门禁', '证据', '候选缺陷'],
                [runId, caseId, row.version, row.status, a.gate.outcome, evidence.id, a.candidates.map(c => c.id).join('；')]] },
        { name: '步骤', rows: [['步骤', '执行状态', '已记录断言', '通过断言'],
                ...row.attempts.flatMap(attempt => attempt.steps.map(s => [s.id, s.status, s.assertions.length, s.assertions.filter(x => x.passed).length]))] },
    ];
    return {
        json: Buffer.from(canonicalJson({ kind: 'native-api-local-report', runId, caseId, gate: a.gate.outcome, row, candidates: a.candidates }) + '\n'),
        csv: Buffer.from('\uFEFF' + tables.flatMap(s => [[s.name], ...s.rows]).map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'),
        xlsx: writeResultWorkbookSheets(tables),
        html: Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>合成 API 原生运行</title>' +
            tables.map(s => '<h2>' + s.name + '</h2><table>' + s.rows.map(r => '<tr>' + r.map(x => '<td>' + escape(x) + '</td>').join('') + '</tr>').join('') + '</table>').join('') + '</html>\n'),
    };
}
