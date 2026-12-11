import { indexAssets } from '../assets/index.js';
import { assess, safeText } from '../assessment/model.js';
import { getTableReviewLink, parseIntakeManifest, tableCoverage, validateTableCase } from '../table-intake/review.js';
import { TABLE_OBSERVATION, TABLE_FAILURE } from '../run/table-evidence.js';
import { csvCell } from '../table-results/index.js';
import { writeResultWorkbookSheets } from '../table-results/xlsx.js';
const invalid = () => { throw new Error('invalid-batch-result-binding'); };
const statuses = ['Error', 'Failed', 'Blocked', 'Flaky', 'Not Run', 'Skipped', 'Passed'];
const split = (s) => s.split(/\r\n|\r|\n/u);
function detailsFor(source, excluded) {
    const lines = split(source.original.expected);
    const keys = new Set();
    const details = source.steps.flatMap((s, i) => {
        if (s.scope === 'out-of-scope')
            return [{ step: s.action, stepLine: s.line, expectedLine: null, key: '', expected: '', status: '范围排除' }];
        if (!s.expectedLines.length)
            return [{ step: s.action, stepLine: s.line, expectedLine: null, key: '', expected: '', status: '未覆盖' }];
        return s.expectedLines.map(n => {
            keys.add(n);
            return { step: s.action, stepLine: s.line, expectedLine: n, key: 'table-step-' + (i + 1) + '-line-' + n, expected: lines[n - 1], status: '未观测' };
        });
    });
    // 未映射附注不能偷偷计为排除，更不能用猜测替代人工确认。
    if (new Set(excluded).size !== excluded.length || excluded.some(n => !Number.isSafeInteger(n) || n < 1 || !lines[n - 1]?.trim() || keys.has(n)))
        return invalid();
    for (const [i, line] of lines.entries())
        if (line.trim() && !keys.has(i + 1))
            details.push({ step: '', stepLine: null, expectedLine: i + 1, key: '', expected: line, status: excluded.includes(i + 1) ? '范围排除' : '待确认' });
    return details;
}
/** 只接受上游从受信账本解析的绑定；这里不颁发授权，不从报告字符串反推事实。 */
export function projectBatchResults(binding, sheets, runs) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u.test(binding.batchId) || !/^[0-9a-f]{64}$/u.test(binding.sourceSha256) ||
        !sheets.length || sheets.length > 32 || sheets.length !== binding.manifestDigests.length || binding.cases.length > 320 ||
        runs.length > binding.cases.length)
        return invalid();
    const manifests = sheets.map(parseIntakeManifest);
    if (manifests.some((m, i) => m.digest !== binding.manifestDigests[i] || m.source.sha256 !== binding.sourceSha256) ||
        new Set(manifests.map(m => m.source.sheet)).size !== sheets.length)
        return invalid();
    const sources = manifests.flatMap(m => m.cases.map(source => ({ m, source })));
    const cases = new Map(binding.cases.map(c => [c.caseId, c]));
    if (sources.length !== cases.size || sources.length !== binding.cases.length || new Set(sources.map(x => x.source.caseId)).size !== sources.length ||
        sources.some(({ source }) => !cases.has(source.caseId)))
        return invalid();
    const checked = runs.map(scan => {
        const assessment = assess(scan);
        if (!assessment.valid)
            return invalid();
        const docs = indexAssets(scan).documents;
        const run = docs.find(d => d.kind === 'TestRun')?.document;
        if (run?.kind !== 'TestRun' || run.purpose !== 'formal' || !['aborted', 'completed'].includes(run.state) || run.plan.length !== 1)
            return invalid();
        return { assessment, docs, run };
    });
    const byRun = new Map(checked.map(r => [r.run.id, r]));
    const linked = binding.cases.flatMap(c => c.runId === null ? [] : [c.runId]);
    if (byRun.size !== runs.length || new Set(linked).size !== linked.length || linked.length !== runs.length || linked.some(id => !byRun.has(id)))
        return invalid();
    const rows = [], reasons = new Set();
    const caseRows = [];
    let requiredSlots = 0, observedSlots = 0, pendingReview = 0, evidencePassedRuns = 0;
    if (binding.safety !== 'clear')
        reasons.add('batch-safety-not-cleared');
    for (const { m, source } of sources) {
        const b = cases.get(source.caseId);
        if (!b.configurations.length || b.configurations.length > 32 || new Set(b.configurations).size !== b.configurations.length ||
            b.configurations.some(c => !c || c.length > 128))
            return invalid();
        const formal = b.runId === null ? undefined : byRun.get(b.runId);
        if (b.unstarted !== undefined && (formal || !['dependency-blocked', 'budget-blocked', 'stopped', 'indeterminate', 'pending'].includes(b.unstarted)))
            return invalid();
        const plan = formal?.run.plan[0];
        let required = [];
        if (formal) {
            if (plan?.testCase.id !== b.caseId || plan.configurations.length !== b.configurations.length ||
                !b.configurations.every(c => plan.configurations.includes(c)))
                return invalid();
            const snap = formal.docs.find(d => d.kind === 'TestCase' && d.document.id === b.caseId && d.digest === plan.testCase.digest)?.document;
            if (snap?.kind !== 'TestCase' || snap.review.status !== 'approved')
                return invalid();
            required = validateTableCase(snap, source);
            const link = getTableReviewLink(snap), scripts = formal.run.execution?.scripts ?? [];
            if (link?.manifestDigest !== m.digest || link.requiredAssertions.length !== required.length ||
                !required.every(k => link.requiredAssertions.includes(k)) ||
                scripts.filter(s => s.path === snap.automation?.entry && s.digest === link.scriptDigest).length !== 1 ||
                !scripts.some(s => s.path !== snap.automation?.entry && s.digest === link.configDigest))
                return invalid();
            formal.assessment.gate.reasons.forEach(reason => reasons.add(b.caseId + ':' + reason));
            const admitted = new Set(formal.assessment.rows.flatMap(r => r.evidence.map(e => e.id)));
            const metadata = formal.docs.map(d => d.document).filter(d => d.kind === 'Evidence');
            const closed = metadata.length === admitted.size && metadata.every(ev => admitted.has(ev.id) && ev.run.id === formal.run.id &&
                ev.execution && ev.attempt === 1 && ev.size > 0 && ev.classification === 'confidential' && (ev.description === TABLE_OBSERVATION && ev.type === 'other' && ev.nature === 'derived' && ev.redaction.status === 'redacted' && ev.mediaType === 'application/json' ||
                ev.description === TABLE_FAILURE && ev.type === 'screenshot' && ev.nature === 'raw' && ev.redaction.status === 'unredacted' && ev.mediaType === 'image/png'));
            if (!closed || formal.run.execution?.engine.name !== 'playwright-core' || formal.run.state !== 'completed' || !formal.run.labels?.includes('supervised-table-core') ||
                !['run:table-evidence', 'run:table-core-policy-binding'].every(id => formal.assessment.gate.checks.some(c => c.id === id && c.outcome === 'pass')))
                reasons.add(b.caseId + ':strict-evidence-unverified');
            else
                evidencePassedRuns++;
        }
        const configStates = [];
        let executed = false;
        for (const configuration of b.configurations) {
            const row = formal?.assessment.rows.find(r => r.caseId === b.caseId && r.configuration === configuration);
            if (formal && !row)
                return invalid();
            const config = formal?.run.configurations.find(c => c.id === configuration);
            const e = formal?.docs.find(d => d.document.id === row?.executionId)?.document;
            if (e && e.kind !== 'ExecutionRecord')
                return invalid();
            if (e?.attempts.length && !['Blocked', 'Skipped', 'Not Run'].includes(e.status))
                executed = true;
            const checks = detailsFor(source, b.excludedExpectedLines ?? []), obs = e?.attempts.at(-1)?.steps.flatMap(s => s.assertions ?? []) ?? [];
            const cov = tableCoverage(required, e);
            let uncertain = cov.foreign > 0, failed = false;
            for (const item of checks) {
                const matches = item.key ? obs.filter(a => a.description === item.key) : [];
                let status = item.status;
                if (item.key) {
                    requiredSlots++;
                    if (matches.length === 1) {
                        observedSlots++;
                        status = matches[0].passed ? 'Passed' : 'Failed';
                        failed ||= status === 'Failed';
                    }
                    else if (matches.length > 1) {
                        status = '重复断言';
                        uncertain = true;
                    }
                    else
                        uncertain = true;
                }
                else if (status !== '范围排除') {
                    uncertain = true;
                    pendingReview++;
                }
                if (rows.length >= 19995)
                    return invalid();
                rows.push({ ...item, sheet: m.source.sheet, row: source.row, originalId: source.original.caseId ?? '', caseId: b.caseId, module: source.original.module ?? '',
                    sourceSteps: source.original.steps, sourceExpected: source.original.expected, scope: m.scope.description, excludedActions: m.scope.excludedActions.join('\n'),
                    configuration, runId: b.runId ?? '', recordId: e?.id ?? '', browser: config?.browser?.name ?? '', viewport: config?.viewport ? config.viewport.width + '×' + config.viewport.height : '',
                    startedAt: e?.startedAt ?? '', finishedAt: e?.finishedAt ?? '', reason: e?.reason ? safeText(e.reason.message) : b.unstarted ?? '', checkedExpected: matches.length === 1 ? safeText(matches[0].expected) : '', actual: matches.length === 1 ? safeText(matches[0].actual) : '', status, evidence: row?.evidence.map(v => v.id).join('\n') ?? '',
                    defects: formal?.assessment.candidates.filter(c => c.executionId === e?.id).map(c => c.id).join('\n') ?? '' });
            }
            const native = row?.status ?? (b.unstarted === 'indeterminate' ? 'Error' : b.unstarted && b.unstarted !== 'pending' ? 'Blocked' : 'Not Run');
            configStates.push(native === 'Passed' ? (failed ? 'Failed' : uncertain ? 'Blocked' : 'Passed') : native);
            if (uncertain || failed || native !== 'Passed')
                reasons.add(b.caseId + ':' + configuration + ':incomplete-or-failed');
        }
        caseRows.push({ caseId: b.caseId, status: statuses.find(s => configStates.includes(s)) ?? 'Not Run', executed });
    }
    const counts = Object.fromEntries(statuses.map(s => [s, caseRows.filter(r => r.status === s).length]));
    const excludedRows = manifests.flatMap(m => m.scope.excludedRows.map(row => ({ sheet: m.source.sheet, row })));
    if (!requiredSlots || observedSlots !== requiredSlots || pendingReview)
        reasons.add('unverified-expectations');
    return { batchId: binding.batchId, sourceSha256: binding.sourceSha256, planned: binding.cases.length, counts, caseRows, rows, excludedRows, requiredSlots, observedSlots, pendingReview,
        evidence: { checkedRuns: runs.length, passedRuns: evidencePassedRuns, notVerifiedCases: caseRows.length - evidencePassedRuns },
        safety: binding.safety ?? 'unknown', unverifiedSlots: requiredSlots - observedSlots, included: caseRows.length, originalInMappedSheets: caseRows.length + excludedRows.length, executed: caseRows.filter(c => c.executed).length,
        gate: reasons.size ? 'blocked' : 'passed', reasons: [...reasons].sort() };
}
function cells(result) {
    const out = [['批次', '原表SHA256', '映射表原行数', '纳入', '排除', '已执行用例', '绑定断言槽', '唯一观测槽', '门禁'],
        [result.batchId, result.sourceSha256, result.originalInMappedSheets, result.included, result.excludedRows.length, result.executed, result.requiredSlots, result.observedSlots, result.gate],
        ['工作表', '原行', '原编号', '测试资产', '模块', '原始步骤', '原始预期', '授权范围', '排除动作', '配置', 'Run ID', '执行记录', '浏览器', '视口', '步骤', '断言', '逐项原预期', '实际', '逐项结论', '证据 ID（执行级）', '候选缺陷（执行级）', '用例结论', '执行器记录的预期', '开始时间', '结束时间', '记录原因', '原步骤行', '原预期行']];
    const state = new Map(result.caseRows.map(r => [r.caseId, r.status]));
    for (const r of result.rows)
        out.push([r.sheet, r.row, r.originalId, r.caseId, r.module, r.sourceSteps, r.sourceExpected, r.scope, r.excludedActions, r.configuration, r.runId, r.recordId, r.browser, r.viewport, r.step, r.key, r.expected, r.actual, r.status, r.evidence, r.defects, state.get(r.caseId), r.checkedExpected, r.startedAt, r.finishedAt, r.reason, r.stepLine ?? '', r.expectedLine ?? '']);
    for (const r of result.excludedRows)
        out.push([r.sheet, r.row, '范围排除']);
    out.push(['用例状态', '数量'], ...Object.entries(result.counts).map(([k, v]) => [k, v]));
    out.push(['严格证据已核验运行数', result.evidence.passedRuns], ['待确认项（逐配置）', result.pendingReview], ['已绑定但未观测槽', result.unverifiedSlots], ['批次安全状态', result.safety]);
    for (const reason of result.reasons)
        out.push(['门禁原因', reason]);
    if (out.length > 20000)
        return invalid();
    return out;
}
export function renderBatchResultsCsv(result) {
    let bytes = 3;
    const lines = [];
    for (const r of cells(result)) {
        const line = r.map(csvCell).join(',');
        bytes += Buffer.byteLength(line) + 2;
        if (bytes > 16 * 1024 * 1024)
            return invalid();
        lines.push(line);
    }
    return '\uFEFF' + lines.join('\r\n') + '\r\n';
}
export function renderBatchResultsXlsx(result) {
    const flat = cells(result);
    const progress = new Map((result.states ?? []).map(x => [x.id, x]));
    const origin = new Map(result.rows.map(x => [x.caseId, x]));
    const unique = new Map(result.rows.filter(x => x.recordId).map(x => [x.recordId, x]));
    const observed = flat.slice(2, 3 + result.rows.length);
    return writeResultWorkbookSheets([
        { name: '批次汇总', rows: [...flat.slice(0, 2), ...flat.slice(3 + result.rows.length + result.excludedRows.length)] },
        { name: '用例明细', rows: [['工作表', '原行', '原编号', '用例', '状态', '执行过', '调度状态', '预留 Run ID（未必有证据）'],
                ...result.caseRows.map(x => {
                    const r = origin.get(x.caseId), p = progress.get(x.caseId);
                    return [r?.sheet ?? '', r?.row ?? '', r?.originalId ?? '', x.caseId, x.status, x.executed ? '是' : '否', p?.state ?? '', p?.reservedRunId ?? ''];
                })] },
        { name: '断言明细', rows: observed },
        { name: '证据索引', rows: [['原编号', 'Run ID', '配置', '执行记录', '证据 ID（执行级）'],
                ...[...unique.values()].filter(x => x.evidence).map(x => [x.originalId, x.runId, x.configuration, x.recordId, x.evidence])] },
        { name: '候选缺陷', rows: [['原编号', 'Run ID', '配置', '执行记录', '候选编号（待审核）'],
                ...[...unique.values()].filter(x => x.defects).map(x => [x.originalId, x.runId, x.configuration, x.recordId, x.defects])] },
        { name: '排除和待确认', rows: [['工作表', '原行', '原编号', '配置', '原预期行', '原因'],
                ...result.excludedRows.map(x => [x.sheet, x.row, '', '', '', '整行排除']),
                ...result.rows.filter(x => !['Passed', 'Failed'].includes(x.status)).map(x => [x.sheet, x.row, x.originalId, x.configuration, x.expectedLine ?? '', x.status])] },
    ]);
}
