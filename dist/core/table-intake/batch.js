import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/index.js';
import { MAX_TABLE_BYTES, prepareTableCases } from './index.js';
const encode = (v) => Buffer.from(JSON.stringify(v, null, 2) + '\n');
const sha = (v) => createHash('sha256').update(v).digest('hex');
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
function fail(reason) { throw new Error(reason); }
/** 单表规则保持不变；批次只登记草案，不推断未映射工作表的范围。 */
export function prepareTableBatch(source, mapping, sheets, createdAt) {
    if (!source.length || source.length > MAX_TABLE_BYTES || !mapping.length || mapping.length > 512 * 1024 ||
        !sheets.length || sheets.length > 128)
        return fail('invalid-batch-size');
    const parsed = parseAssetBytes(mapping, 'batch-mapping.json', 'json');
    if (!parsed.ok || !record(parsed.value))
        return fail('invalid-batch-mapping');
    const { version, mappings } = parsed.value;
    if (Object.keys(parsed.value).some(k => !['version', 'mappings'].includes(k)) || version !== 1 ||
        !Array.isArray(mappings) || !mappings.length || mappings.length > 32)
        return fail('invalid-batch-mapping');
    const available = new Map(sheets.map(s => [s.name, s]));
    if (available.size !== sheets.length)
        return fail('ambiguous-sheet');
    const selected = new Set(), paths = new Set(), entries = [];
    const parts = [];
    let sourceId, includedRows = 0, excludedRows = 0, notesWithoutStep = 0, bytes = 0;
    for (const m of mappings) {
        if (!record(m) || typeof m.sheet !== 'string' || typeof m.sourceId !== 'string')
            return fail('invalid-batch-mapping');
        if (sourceId !== undefined && sourceId !== m.sourceId)
            return fail('mixed-source-id');
        sourceId = m.sourceId;
        const sheet = available.get(m.sheet);
        if (!sheet)
            return fail('sheet-not-found');
        if (selected.has(sheet.name))
            return fail('duplicate-sheet-mapping');
        selected.add(sheet.name);
        if (new Set(sheet.rows.map(r => r.row)).size !== sheet.rows.length)
            return fail('ambiguous-row');
        if (!record(m.scope) || !Array.isArray(m.scope.rows) || includedRows + m.scope.rows.length > 320)
            return fail('invalid-batch-scope');
        const single = prepareTableCases(source, encode(m), [sheet], createdAt);
        const manifestPath = 'sheets/sheet-' + (parts.length + 1) + '/import-manifest.json';
        const manifest = single.entries.find(e => e.path === 'import-manifest.json');
        if (!manifest)
            return fail('missing-sheet-manifest');
        for (const entry of single.entries) {
            const path = entry.path === 'import-manifest.json' ? manifestPath : entry.path;
            if (paths.has(path))
                return fail('duplicate-entry');
            paths.add(path);
            bytes += entry.bytes.length;
            if (bytes > 32 * 1024 * 1024)
                return fail('batch-output-limit');
            entries.push({ path, bytes: entry.bytes });
        }
        includedRows += single.summary.includedRows;
        excludedRows += single.summary.excludedRows;
        notesWithoutStep += single.summary.notesWithoutStep;
        parts.push({ ...single.summary, manifestPath, manifestSha256: sha(manifest.bytes) });
    }
    const unselectedSheets = sheets.map(s => s.name).filter(n => !selected.has(n));
    const summary = { sourceSha256: sha(source), mappingSha256: sha(mapping), sourceId, selectedSheets: parts.length,
        unselectedSheets, includedRows, excludedRows, notesWithoutStep, executable: false, approved: false };
    entries.push({ path: 'batch-manifest.json', bytes: encode({ version: 1, status: 'draft', ...summary, sheets: parts }) });
    return { summary, entries };
}
