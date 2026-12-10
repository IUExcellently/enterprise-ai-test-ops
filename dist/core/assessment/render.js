// XML 1.0 不能包含这些控制字符，即便转义也不合法。
const esc = (s) => s
    .replace(/[&<>"']/gu, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/gu, '�');
// 所有动态字段仅出现在文本/转义后的属性中；Markdown 不启用 HTML、链接或格式控制。
const md = (s) => esc(s)
    .replace(/[\\`*_{}[\]()#+.!|~-]/gu, '\\$&')
    .replace(/\s+/gu, ' ');
export function renderReport(model, format) {
    if (format === 'json')
        return JSON.stringify(model, null, 2) + '\n';
    if (!model.valid) {
        const why = model.gate.reasons.join(', ');
        if (format === 'junit')
            return ('<?xml version="1.0" encoding="UTF-8"?><testsuite name="invalid-run" tests="1" errors="1"><testcase name="run-validation"><error>' +
                esc(why) +
                '</error></testcase></testsuite>\n');
        if (format === 'html')
            return ('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>无效运行</title><h1>运行不可核验</h1><p>' +
                esc(why) +
                '</p></html>\n');
        return '# 运行不可核验\n\n' + md(why) + '\n';
    }
    const { rows, summary, run, gate, candidates } = model;
    if (format === 'junit') {
        const failures = summary.counts.Failed + summary.counts.Flaky, errors = summary.counts.Error, skipped = summary.counts.Blocked + summary.counts.Skipped + summary.counts['Not Run'];
        return ('<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="' +
            esc(run.id) +
            '" tests="' +
            rows.length +
            '" failures="' +
            failures +
            '" errors="' +
            errors +
            '" skipped="' +
            skipped +
            '"><properties><property name="gate" value="' +
            gate.outcome +
            '"/><property name="businessAcceptance" value="not-assessed"/></properties>\n' +
            rows
                .map((r) => {
                const tag = r.status === 'Passed'
                    ? ''
                    : r.status === 'Failed' || r.status === 'Flaky'
                        ? 'failure'
                        : r.status === 'Error'
                            ? 'error'
                            : 'skipped';
                return ('<testcase classname="' +
                    esc(r.configuration) +
                    '" name="' +
                    esc(r.caseId + ' ' + r.title) +
                    '">' +
                    (tag ? '<' + tag + ' type="' + esc(r.status) + '" message="' + esc(r.status) + '"/>' : '') +
                    '</testcase>');
            })
                .join('\n') +
            '\n</testsuite>\n');
    }
    const summaryText = '计划 ' +
        summary.planned +
        '，已执行 ' +
        summary.executed +
        '，通过 ' +
        summary.counts.Passed +
        '，尝试 ' +
        summary.attempts +
        '，重试 ' +
        summary.retries;
    const sections = [
        ['概要', [summaryText, '自动化：' + model.automationOutcome + '；质量门禁：' + gate.outcome + '；人工验收：未评定']],
        ['证据容量（参考值，非采集硬限制）', [
                '已核验证据 ' + model.evidenceInventory.count + ' 件；逻辑字节 ' + (model.evidenceInventory.logicalBytes ?? '未知') +
                    '；达到单件参考值 ' + model.evidenceInventory.itemsAtLimit + ' 件，超过 ' + model.evidenceInventory.itemsOverLimit +
                    ' 件，无单件参考值 ' + model.evidenceInventory.unclassifiedItems + ' 件。未计临时文件及磁盘占用。',
            ]],
        ['状态统计', Object.entries(summary.counts).map(([k, v]) => k + ': ' + v)],
        [
            '门禁规则',
            gate.checks.map((c) => c.id + ' [' + c.level + '] ' + c.outcome + '：' + c.reason + '；实际 ' + c.actual + '，要求 ' + c.expected),
        ],
        [
            '用例与配置',
            rows.map((r) => r.caseId +
                '@' +
                r.version +
                ' / ' +
                r.configuration +
                '：' +
                r.title +
                ' — ' +
                r.status +
                '（尝试 ' +
                r.attempts.map((a) => a.number + ':' + a.status).join(', ') +
                '；证据 ' +
                r.evidence.map((e) => e.id).join(', ') +
                '）'),
        ],
        [
            '跨配置疑似关联（非根因判断）',
            model.candidateGroups.map((g) => g.caseId + '：' + g.candidateIds.join('、')),
        ],
        [
            '疑似缺陷（未确认）',
            candidates.map((d) => d.id +
                ' / ' +
                d.caseId +
                ' / ' +
                d.configuration +
                '：' +
                d.steps.join(' → ') +
                '；期望 ' +
                d.expected +
                '；实际 ' +
                d.actual +
                '（断言文本，非结构化值；根因及严重程度未知）'),
        ],
    ];
    if (format === 'html')
        return ('<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'"><title>AI TestOps 测试报告</title></head><body><h1>' +
            esc(run.id) +
            '</h1>' +
            sections
                .map(([label, items]) => '<h2>' + esc(label) + '</h2><ul>' + items.map((i) => '<li>' + esc(i) + '</li>').join('') + '</ul>')
                .join('') +
            '</body></html>\n');
    return ('# AI TestOps · ' +
        md(run.id) +
        '\n\n' +
        sections.map(([label, items]) => '## ' + label + '\n\n' + items.map((i) => '- ' + md(i)).join('\n')).join('\n\n') +
        '\n');
}
