import { canonicalJson } from '../../core/assets/index.js';
import { readNativeApiClosure } from './native-api-readback.js';
import { csvCell } from '../../core/table-results/index.js';
import { writeResultWorkbookSheets } from '../../core/table-results/xlsx.js';
const escape = (s) => String(s).replace(/[&<>"']/gu, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] ?? c));
/** 宿主从同一真实原生目录重新核验后才渲染；不接受消费端提交的 JSON 结果。 */
export function renderNativeApiReports(directory, runId, caseId, contract) {
    const { assessment: a, row, evidence, requests, observations } = readNativeApiClosure(directory, runId, caseId, contract);
    const tables = [
        { name: '运行', rows: [['Run', '用例', '版本', '执行状态', '质量门禁', '实际请求数', '证据', '证据摘要', '候选缺陷'],
                [runId, caseId, row.version, row.status, a.gate.outcome, requests, evidence.id, evidence.digest, a.candidates.map(c => c.id).join('；')]] },
        { name: '步骤', rows: [['步骤', '执行状态', '已记录断言', '通过断言'],
                ...observations.map(s => [s.id, s.status, s.total, s.passing])] },
    ];
    return {
        json: Buffer.from(canonicalJson({ kind: 'native-api-local-report', runId, caseId, gate: a.gate.outcome, row, requests, observations, evidence, candidates: a.candidates }) + '\n'),
        csv: Buffer.from('\uFEFF' + tables.flatMap(s => [[s.name], ...s.rows]).map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n'),
        xlsx: writeResultWorkbookSheets(tables),
        html: Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>合成 API 原生运行</title>' +
            tables.map(s => '<h2>' + s.name + '</h2><table>' + s.rows.map(r => '<tr>' + r.map(x => '<td>' + escape(x) + '</td>').join('') + '</tr>').join('') + '</table>').join('') + '</html>\n'),
    };
}
