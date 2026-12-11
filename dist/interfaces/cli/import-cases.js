import { extname } from 'node:path';
import { parseArgs } from 'node:util';
import { publishDraftEntries, readDraftInput } from '../../adapters/fs-draft-store/index.js';
import { readXlsx } from '../../adapters/spreadsheet-xlsx/index.js';
import { MAX_TABLE_BYTES, prepareTableCases, readCsv } from '../../core/table-intake/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
const HELP = '用法：testops import-cases <file.csv|file.xlsx> --mapping <mapping.json> [--out <新目录> --apply] [--json]\n默认只预览；只产生待审资产，不授权或执行测试。\n';
export function runImportCases(argv, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, options: {
                mapping: { type: 'string' }, out: { type: 'string' }, apply: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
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
    const { mapping, out, apply, json } = args.values;
    if (!input || args.positionals.length !== 1 || !mapping || Boolean(apply) !== Boolean(out)) {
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
        const map = readDraftInput(mapping, 128 * 1024);
        const result = prepareTableCases(table, map, ext === '.csv' ? [readCsv(table)] : readXlsx(table), new Date().toISOString());
        if (out)
            publishDraftEntries(out, result.entries, false);
        const s = result.summary;
        io.stdout((json ? JSON.stringify({ reportVersion: 1, dryRun: !apply, summary: s }) :
            (apply ? '已写入待审草案' : '预演') + '：纳入 ' + s.includedRows + ' 行，排除 ' + s.excludedRows + ' 行，排除 ' + s.excludedSteps + ' 步；未关联预期行 ' + s.notesWithoutStep + '。未运行。') + '\n');
        return ExitCode.Success;
    }
    catch (e) {
        const m = e instanceof Error ? e.message : '';
        const code = /^(?:ambiguous-column|ambiguous-merge|missing-column|invalid-mapping|invalid-row|sheet-not-found|header-not-found|invalid-expected|duplicate-case-id|invalid-steps|asset-validation-failed|xlsx-[a-z-]{1,35}|invalid-csv|csv-limit)$/u.test(m) ? m : 'import-rejected';
        if (json)
            io.stdout(JSON.stringify({ reportVersion: 1, error: code }) + '\n');
        else
            io.stderr('无法导入表格（' + code + '）；请核对文件、映射和新目录。\n');
        return ExitCode.Failure;
    }
}
