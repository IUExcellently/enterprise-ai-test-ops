import { indexAssets } from '../../core/assets/index.js';
import { MAX_TABLE_BYTES } from '../../core/table-intake/index.js';
import { digestTableBytes, MAX_INTAKE_MANIFEST_BYTES, parseIntakeManifest, TABLE_ASSERTION, TABLE_CONFIG, TABLE_REVIEW, validateTableCase } from '../../core/table-intake/review.js';
import { parseArgs } from 'node:util';
import { dirname, join } from 'node:path';
import { readDraftInput } from '../../adapters/fs-draft-store/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
const help = '用法：testops table-review <manifest.json> --source <原表> --case-file <待审用例.json> --config <可信候选配置> [--json]\n只读生成审核材料；不批准、不加载脚本、不运行。\n';
export function runTableReview(argv, io) {
    try {
        const { values, positionals } = parseArgs({ args: [...argv], allowPositionals: true, options: {
                source: { type: 'string' }, 'case-file': { type: 'string' }, config: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
            } });
        if (values.help) {
            io.stdout(help);
            return ExitCode.Success;
        }
        const [file] = positionals, cf = values['case-file'];
        if (!file || positionals.length !== 1 || !values.source || !cf || !values.config) {
            io.stderr(help);
            return ExitCode.Usage;
        }
        const manifest = parseIntakeManifest(readDraftInput(file, MAX_INTAKE_MANIFEST_BYTES));
        if (digestTableBytes(readDraftInput(values.source, MAX_TABLE_BYTES)) !== 'sha256:' + manifest.source.sha256)
            throw Error();
        const bytes = readDraftInput(cf, 1024 * 1024);
        const index = indexAssets({ mode: 'file', files: 1, entries: [{ path: 'candidate.json', bytes }], issues: [] });
        const asset = index.documents[0], c = asset?.document;
        if (!index.report.ok || !asset?.digest || c?.kind !== 'TestCase' || c.origin.importedFrom?.system !== 'local-table' ||
            c.review.status === 'approved' || c.automation?.status !== 'automated' || !c.automation.entry)
            throw Error();
        const row = manifest.cases.find(r => r.caseId === c.id);
        if (!row)
            throw Error();
        const keys = validateTableCase(c, row);
        const entry = c.automation.entry;
        const scriptDigest = digestTableBytes(readDraftInput(join(dirname(values.config), ...entry.split('/')), 512 * 1024));
        const configDigest = digestTableBytes(readDraftInput(values.config, 512 * 1024));
        const reviewLinks = [
            { system: TABLE_REVIEW, key: manifest.digest + '/' + scriptDigest.slice(7) },
            { system: TABLE_CONFIG, key: configDigest },
            ...keys.map(key => ({ system: TABLE_ASSERTION, key })),
        ];
        io.stdout(JSON.stringify({ reportVersion: 1, outcome: 'review-required', executed: false, authorization: 'not-granted',
            source: manifest.source, row: row.row, caseId: c.id, version: c.version, caseDigest: asset.digest,
            stopCondition: manifest.scope.stopCondition, excludedActions: manifest.scope.excludedActions,
            script: { entry, digest: scriptDigest }, configDigest, reviewLinks }, null, values.json ? undefined : 2) + '\n');
        return ExitCode.Success;
    }
    catch {
        io.stdout('{"reportVersion":1,"outcome":"table-review-rejected","executed":false}\n');
        return ExitCode.Failure;
    }
}
