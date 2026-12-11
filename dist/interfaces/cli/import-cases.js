import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { publishDraftEntries, readDraftInput } from '../../adapters/fs-draft-store/index.js';
import { readXlsx } from '../../adapters/spreadsheet-xlsx/index.js';
import { prepareTableBatch } from '../../core/table-intake/batch.js';
import { MAX_TABLE_BYTES, prepareTableCases, readCsv } from '../../core/table-intake/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
const HELP = '用法：testops import-cases <file.csv|file.xlsx> (--mapping <mapping.json> | --batch-mapping <batch.json>) [--out <新目录> --apply] [--json]\n默认只预览；只产生待审资产，不授权或执行测试。\n';
export function runImportCases(argv, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, options: {
                mapping: { type: 'string' }, 'batch-mapping': { type: 'string' }, out: { type: 'string' }, apply: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
            } });
    }
    catch {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(HELP);
        return ExitCode.Success;
    }
    const [input] = args.positionals;
    const { mapping, 'batch-mapping': batchMapping, out, apply, json } = args.values;
    if (!input || args.positionals.length !== 1 || Boolean(mapping) === Boolean(batchMapping) || Boolean(apply) !== Boolean(out)) {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    try {
        const ext = extname(input).toLowerCase();
        if (ext !== '.csv' && ext !== '.xlsx') {
            io.stderr(HELP);
            return ExitCode.Usage;
        }
        const table = readDraftInput(input, MAX_TABLE_BYTES);
        const sheets = ext === '.csv' ? [readCsv(table)] : readXlsx(table), when = new Date().toISOString();
        if (batchMapping) {
            const batch = prepareTableBatch(table, readDraftInput(batchMapping, 512 * 1024), sheets, when);
            if (out)
                publishDraftEntries(out, batch.entries, false);
            io.stdout((json ? JSON.stringify({ reportVersion: 1, dryRun: !apply, mode: 'batch-draft', summary: batch.summary }) :
                (apply ? '已写入批次待审草案' : '批次预演') + '，未批准、未执行。') + '\n');
            return ExitCode.Success;
        }
        if (!mapping)
            return ExitCode.Usage;
        const map = readDraftInput(mapping, 128 * 1024);
        const result = prepareTableCases(table, map, sheets, when);
        if (out)
            publishDraftEntries(out, result.entries, false);
        const s = result.summary;
        io.stdout((json ? JSON.stringify({ reportVersion: 1, dryRun: !apply, summary: s }) :
            (apply ? '已写入待审草案' : '预演') + '：纳入 ' + s.includedRows + ' 行，排除 ' + s.excludedRows + ' 行，排除 ' + s.excludedSteps + ' 步；未关联预期行 ' + s.notesWithoutStep + '。未运行。') + '\n');
        return ExitCode.Success;
    }
    catch (e) {
        const m = e instanceof Error ? e.message : '';
        const code = /^(?:batch-[a-z-]{1,40}|invalid-batch-(?:size|mapping|scope)|ambiguous-sheet|ambiguous-row|mixed-source-id|duplicate-sheet-mapping|ambiguous-column|ambiguous-merge|missing-column|invalid-mapping|invalid-row|sheet-not-found|header-not-found|invalid-expected|duplicate-case-id|invalid-steps|asset-validation-failed|xlsx-[a-z-]{1,35}|invalid-csv|csv-limit)$/u.test(m) ? m : 'import-rejected';
        if (json)
            io.stdout(JSON.stringify({ reportVersion: 1, error: code }) + '\n');
        else
            io.stderr('无法导入表格（' + code + '）；请核对文件、映射和新目录。\n');
        return ExitCode.Failure;
    }
}
