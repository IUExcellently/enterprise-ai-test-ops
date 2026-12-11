import { dirname, resolve } from 'node:path';
import { realpathSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { parseAssetBytes } from '../../core/assets/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
import { prepareSupervisedTableCoreBatch } from './table-core-batch.js';
import { checkedTableConsumerPath, loadTableCoreConsumerInput } from './table-core-preflight.js';
const help = '用法：testops table-batch-preflight <batch.json> [--json]\n只读审核固定合成表格批次；不授权、不写入、不启动浏览器。\n';
const no = () => { throw Error('invalid-table-batch-preflight'); };
const fields = (v, keys) => !!v && typeof v === 'object' &&
    !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
const number = (x) => typeof x === 'number' && Number.isSafeInteger(x) ? x : no();
const strings = (x) => Array.isArray(x) && x.every(v => typeof v === 'string') ? x : no();
export function runTableBatchPreflight(argv, io) {
    let parsed;
    try {
        parsed = parseArgs({ args: [...argv], allowPositionals: true, options: {
                help: { type: 'boolean', short: 'h' }, json: { type: 'boolean' },
            } });
    }
    catch {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (parsed.values.help) {
        io.stdout(help);
        return ExitCode.Success;
    }
    const [file] = parsed.positionals;
    if (!file || parsed.positionals.length !== 1) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    const emit = (content) => io.stdout(JSON.stringify({ reportVersion: 1, authorization: 'not-granted',
        executed: false, browserStarted: false, ...content }, null, parsed.values.json ? undefined : 2) + '\n');
    try {
        const path = resolve(file), root = realpathSync(dirname(path));
        const read = parseAssetBytes(loadReviewFile(path, 64 * 1024), 'batch.json', 'json');
        const doc = read.ok ? read.value : no();
        if (!fields(doc, ['version', 'batchId', 'mapping', 'deadlineMs', 'maxCases', 'maxUnits', 'cases']) || doc.version !== 1 ||
            typeof doc.batchId !== 'string' || !Array.isArray(doc.cases) || doc.cases.length < 1 || doc.cases.length > 24)
            return no();
        const cases = doc.cases.map(item => {
            if (!fields(item, ['input', 'dependsOn', 'timeoutMs', 'excludedExpectedLines']) || !Array.isArray(item.excludedExpectedLines))
                return no();
            const f = checkedTableConsumerPath(root, item.input);
            const loaded = loadTableCoreConsumerInput(f);
            if (loaded.root !== root)
                return no();
            return { input: loaded.input, dependsOn: strings(item.dependsOn), timeoutMs: number(item.timeoutMs),
                excludedExpectedLines: item.excludedExpectedLines.map(number) };
        });
        const { material, plan } = prepareSupervisedTableCoreBatch({ batchId: doc.batchId, mappingFile: checkedTableConsumerPath(root, doc.mapping),
            deadlineMs: number(doc.deadlineMs), maxCases: number(doc.maxCases), maxUnits: number(doc.maxUnits), cases });
        emit({ outcome: 'review-required', reviewDigest: plan.reviewDigest, material, fixtureVerification: 'declared-only' });
        return ExitCode.Success;
    }
    catch {
        emit({ outcome: 'table-batch-preflight-rejected' });
        return ExitCode.Failure;
    }
}
