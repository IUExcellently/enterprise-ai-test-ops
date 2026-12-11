import { createHash } from 'node:crypto';
import { indexAssets, parseAssetBytes } from '../assets/index.js';
export const MAX_TABLE_BYTES = 8 * 1024 * 1024;
const fields = ['title', 'steps', 'expected', 'caseId', 'module', 'priority', 'preconditions', 'data', 'device', 'role'];
const json = (o) => new TextEncoder().encode(JSON.stringify(o, null, 2) + '\n');
const sha = (b) => createHash('sha256').update(b).digest('hex');
function fail(code = 'invalid-mapping') { throw new Error(code); }
function object(v, keys) {
    if (!v || typeof v !== 'object' || Array.isArray(v) || Object.keys(v).some(k => !keys.includes(k)))
        return fail();
    return v;
}
function int(v, max) {
    return typeof v === 'number' && Number.isSafeInteger(v) && v >= 1 && v <= max ? v : fail();
}
function label(v, max) {
    return typeof v === 'string' && v.trim() && v.length <= max && !Array.from(v).some(c => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ? v : fail();
}
const byLine = (s) => s.split(/\r\n|\r|\n/u);
function range(ref) {
    const m = /^([A-Z]+)(\d+):([A-Z]+)(\d+)$/u.exec(ref);
    if (!m)
        return fail("invalid-merge");
    const col = (v) => Array.from(v).reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
    return { fromCol: col(m[1]), fromRow: Number(m[2]), toCol: col(m[3]), toRow: Number(m[4]) };
}
export function readCsv(bytes) {
    if (!bytes.length || bytes.length > MAX_TABLE_BYTES)
        return fail('invalid-csv');
    const input = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    const rows = [];
    let values = [], value = '', state = 'start';
    let row = 1, line = 1;
    function cell() {
        if (values.length >= 128 || value.length > 16000)
            return fail('csv-limit');
        values.push(value);
        value = '';
        state = 'start';
    }
    function record() {
        cell();
        if (rows.length >= 5001)
            return fail('csv-limit');
        rows.push({ row, values });
        values = [];
        row = line;
    }
    for (let i = 0; i < input.length; i++) {
        const c = input[i];
        if (c === '\0' || value.length > 16000)
            return fail('invalid-csv');
        if (c === '\r' || c === '\n') {
            const separator = c === '\r' && input[i + 1] === '\n' ? (i++, '\r\n') : c;
            line++;
            if (state === 'quoted')
                value += separator;
            else
                record();
        }
        else if (c === '"') {
            if (state === 'start')
                state = 'quoted';
            else if (state === 'quoted' && input[i + 1] === '"') {
                value += '"';
                i++;
            }
            else if (state === 'quoted')
                state = 'closed';
            else
                return fail('invalid-csv');
        }
        else if (c === ',' && state !== 'quoted')
            cell();
        else {
            if (state === 'closed')
                return fail('invalid-csv');
            value += c;
            if (state === 'start')
                state = 'plain';
        }
    }
    if (state === 'quoted')
        return fail('invalid-csv');
    if (state !== 'start' || values.length)
        record();
    return { name: 'CSV', rows, merges: [] };
}
/** 按显式列名和来源行生成未审核用例；不从表格文本推断操作权限。 */
export function prepareTableCases(source, mapping, sheets, createdAt) {
    if (!source.length || source.length > MAX_TABLE_BYTES || !mapping.length || mapping.length > 128 * 1024)
        return fail('invalid-input-size');
    const parsed = parseAssetBytes(mapping, 'mapping.json', 'json');
    if (!parsed.ok)
        return fail();
    const config = object(parsed.value, ['version', 'sourceId', 'sheet', 'headerRow', 'columns', 'scope']);
    if (config.version !== 1 || typeof config.sourceId !== 'string' || !/^[a-z][a-z0-9-]{0,39}$/u.test(config.sourceId))
        return fail();
    const sheetName = label(config.sheet, 120), headerRow = int(config.headerRow, 1048576);
    const matching = sheets.filter(s => s.name === sheetName);
    if (matching.length !== 1)
        return fail('sheet-not-found');
    const sheet = matching[0];
    const header = sheet.rows.find(r => r.row === headerRow);
    if (!header)
        return fail('header-not-found');
    const rows = sheet.rows.filter(r => r.row > headerRow && r.values.some(v => v.trim()));
    const byRow = new Map(rows.map(r => [r.row, r.values]));
    const merges = (sheet.merges ?? []).map(range);
    const cols = object(config.columns, fields);
    const index = new Map();
    for (const field of fields) {
        if (!Object.hasOwn(cols, field))
            continue;
        const name = label(cols[field], 180);
        const hits = header.values.flatMap((v, i) => v.trim() === name ? [i] : []);
        const position = hits[0];
        if (hits.length !== 1 || position === undefined || [...index.values()].includes(position))
            return fail('ambiguous-column');
        if (merges.some(m => headerRow >= m.fromRow && headerRow <= m.toRow && position >= m.fromCol && position <= m.toCol))
            return fail("ambiguous-column");
        index.set(field, position);
    }
    if (!['title', 'steps', 'expected'].every(f => index.has(f)))
        return fail('missing-column');
    const scope = object(config.scope, ['description', 'stopCondition', 'excludedActions', 'rows']);
    const description = label(scope.description, 300), stopCondition = label(scope.stopCondition, 300);
    if (!Array.isArray(scope.excludedActions) || scope.excludedActions.length > 40)
        return fail();
    const excludedActions = scope.excludedActions.map(a => label(a, 180));
    if (!Array.isArray(scope.rows) || !scope.rows.length || scope.rows.length > 160)
        return fail();
    const already = new Set(), ids = new Set(), entries = [];
    const originals = scope.rows.map(m => {
        const pick = object(m, ['row', 'throughStep', 'expectedByStep']);
        const row = int(pick.row, 1048576), values = byRow.get(row);
        if (!values || already.has(row))
            return fail('invalid-row');
        if ([...index.values()].some(c => merges.some(m => row >= m.fromRow && row <= m.toRow && c >= m.fromCol && c <= m.toCol && (row !== m.fromRow || c !== m.fromCol))))
            return fail("ambiguous-merge");
        already.add(row);
        const original = Object.fromEntries([...index].map(([f, i]) => [f, values[i] ?? '']));
        const title = label(original.title, 180), rawSteps = original.steps ?? '', rawExpected = original.expected ?? '';
        const lines = byLine(rawSteps), expectedLines = byLine(rawExpected);
        const steps = lines.map((raw, i) => ({ raw, line: i + 1 })).filter(l => l.raw.trim());
        if (!steps.length || steps.length > 80)
            return fail('invalid-steps');
        const throughStep = pick.throughStep === undefined ? steps.length : int(pick.throughStep, steps.length);
        const expectedByStep = new Map();
        if (pick.expectedByStep !== undefined) {
            if (!Array.isArray(pick.expectedByStep) || pick.expectedByStep.length > 80)
                return fail();
            for (const v of pick.expectedByStep) {
                const pair = object(v, ['step', 'line']);
                const step = int(pair.step, throughStep), line = int(pair.line, expectedLines.length);
                if (!expectedLines[line - 1]?.trim() || expectedByStep.get(step)?.includes(line))
                    return fail('invalid-expected');
                expectedByStep.set(step, [...(expectedByStep.get(step) ?? []), line]);
            }
        }
        const caseId = 'tc-sheet-' + sha(JSON.stringify([config.sourceId, sheetName, original.caseId?.trim() || row])).slice(0, 32);
        if (ids.has(caseId))
            return fail('duplicate-case-id');
        ids.add(caseId);
        const priority = { 'P0': 'critical', 'P1': 'high', 'P2': 'medium', 'P3': 'low' }[original.priority?.trim().toUpperCase()] ?? 'medium';
        const stepRefs = steps.map(({ raw, line }, i) => ({ line, action: raw.trim(), scope: i < throughStep ? 'in-scope' : 'out-of-scope', expectedLines: expectedByStep.get(i + 1) ?? [] }));
        const draft = {
            schemaVersion: 1, kind: 'TestCase', id: caseId, version: 1, title, testType: 'ui', priority, covers: [],
            preconditions: byLine(original.preconditions ?? '').filter(s => s.trim()).map(s => s.trim()),
            steps: stepRefs.slice(0, throughStep).map((s, i) => ({ id: 'step-' + (i + 1), action: s.action,
                ...(s.expectedLines.length ? { expected: s.expectedLines.map(n => expectedLines[n - 1]).join('\n') } : {}) })),
            automation: { status: 'none' }, review: { status: 'draft' },
            origin: { method: 'imported', createdBy: { type: 'program', id: 'testops-import-cases' }, createdAt, importedFrom: { system: 'local-table', key: caseId } },
        };
        entries.push({ path: 'assets/test-cases/' + caseId + '.json', bytes: json(draft) });
        return { row, caseId, original, steps: stepRefs,
            unassignedExpectedLines: expectedLines.flatMap((v, i) => v.trim() && ![...expectedByStep.values()].some(list => list.includes(i + 1)) ? [i + 1] : []) };
    }).sort((a, b) => a.row - b.row);
    const { report } = indexAssets({ mode: 'collection', files: entries.length, entries, issues: [] });
    if (!report.ok)
        return fail('asset-validation-failed');
    const sourceSha256 = sha(source), mappingSha256 = sha(mapping);
    const manifest = { version: 1, status: 'draft', source: { sha256: sourceSha256, sourceId: config.sourceId, sheet: sheetName, headerRow, merges: sheet.merges ?? [] },
        mapping: { version: 1, sha256: mappingSha256, columns: cols }, scope: { description, stopCondition, excludedActions,
            includedRows: originals.map(o => o.row), excludedRows: rows.filter(r => !already.has(r.row)).map(r => r.row) },
        cases: originals };
    const summary = { sourceSha256, mappingSha256, sheet: sheetName, sourceRows: rows.length, includedRows: originals.length,
        excludedRows: rows.length - originals.length, notesWithoutStep: originals.reduce((n, o) => n + o.unassignedExpectedLines.length, 0),
        inScopeSteps: originals.reduce((n, o) => n + o.steps.filter(s => s.scope === 'in-scope').length, 0),
        excludedSteps: originals.reduce((n, o) => n + o.steps.filter(s => s.scope === 'out-of-scope').length, 0),
        executable: false, approved: false };
    return { summary, entries: [...entries, { path: 'import-manifest.json', bytes: json(manifest) }] };
}
