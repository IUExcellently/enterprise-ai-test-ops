import { extname } from 'node:path';
import { lstatSync, readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { tableAuthorityPaths, parseTableTrust, verifyTableGrant } from '../../adapters/table-authority/local.js';
import { describeTableConsumerBrowser, getTableConsumerFixture, launchTableConsumerBrowser, openTableConsumerViewport } from '../../adapters/playwright/table-consumer-fixture.js';
import { readXlsx } from '../../adapters/spreadsheet-xlsx/index.js';
import { canonicalJson } from '../../core/assets/index.js';
import { MAX_TABLE_BYTES, prepareTableCases, readCsv } from '../../core/table-intake/index.js';
import { MAX_INTAKE_MANIFEST_BYTES, digestTableBytes, getTableReviewLink, parseIntakeManifest } from '../../core/table-intake/review.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
import { checkedTableConsumerPath, loadTableCoreConsumerInput } from './table-core-preflight.js';
import { runSupervisedTableCore } from './table-core-formal-run.js';
const help = '用法：testops table-core-consumer <input.json> --mapping <相对路径> (--prepare-case | --review | --approval <相对路径>)\ntestops table-core-consumer --fixture   显示安装包自带夹具摘要。\n固定本机合成选中场景；执行须凭独立签名授权和系统信任配置。\n';
const authorityPaths = () => { try {
    return tableAuthorityPaths();
}
catch {
    return deny('independent-table-approval-required');
} };
const modes = ['healthy', 'wrong-selection', 'restored'];
const deny = (code = 'consumer-material-mismatch') => { throw Error(code); };
const hash = (value) => digestTableBytes(Buffer.from(canonicalJson(value)));
const productPins = () => [
    './table-core-consumer.js', './table-core-preflight.js', './review-bundle.js', '../../adapters/table-authority/local.js',
    '../../adapters/playwright/table-consumer-fixture.js', '../../adapters/spreadsheet-xlsx/index.js', '../../adapters/spreadsheet-xlsx/reader.js',
    '../../core/table-intake/index.js',
].map(file => ({ file, digest: digestTableBytes(readFileSync(new URL(file, import.meta.url))) }));
export async function runTableCoreConsumer(argv, ctx, io, signal) {
    if (argv.length === 1 && argv[0] === '--fixture') {
        io.stdout(JSON.stringify({ reportVersion: 1, fixture: 'fixed-table-market', ...getTableConsumerFixture(), authorization: 'not-granted' }) + '\n');
        return ExitCode.Success;
    }
    let a;
    try {
        a = parseArgs({ args: [...argv], allowPositionals: true, options: {
                mapping: { type: 'string' }, 'prepare-case': { type: 'boolean' }, review: { type: 'boolean' }, approval: { type: 'string' }, help: { type: 'boolean', short: 'h' },
            } });
    }
    catch {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (a.values.help) {
        io.stdout(help);
        return ExitCode.Success;
    }
    const [file] = a.positionals, { mapping, review, approval, 'prepare-case': prepare } = a.values;
    if (!file || a.positionals.length !== 1 || !mapping || [review, approval, prepare].filter(Boolean).length !== 1) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    const emit = (v) => io.stdout(JSON.stringify({ reportVersion: 1, ...v }) + '\n');
    let consumedOrUnknown = false;
    try {
        // 未配置隔离身份时，应在解析或启动其他运行时之前拒绝正式入口。
        const paths = approval ? authorityPaths() : undefined;
        const { root, input, result } = loadTableCoreConsumerInput(file);
        if (paths)
            for (const dir of [root, result.assets, result.runs]) {
                const s = lstatSync(dir);
                if (!s.isDirectory() || s.uid !== paths.uid || (s.mode & 0o077) !== 0)
                    return deny('consumer-private-workspace-required');
            }
        if (Number(new URL(input.target).port) < 1024)
            return deny('consumer-target-port-rejected');
        const fixture = getTableConsumerFixture();
        if (hash(input.fixtureDigests) !== hash(fixture.fixtureDigests) ||
            hash(result.scope.resources) !== hash([...fixture.allowedAssets].sort((l, r) => l.path.localeCompare(r.path, 'en'))))
            return deny('consumer-fixture-mismatch');
        const mapFile = checkedTableConsumerPath(root, mapping), map = loadReviewFile(mapFile, 128 * 1024);
        const table = loadReviewFile(input.source, MAX_TABLE_BYTES), original = loadReviewFile(input.manifest, MAX_INTAKE_MANIFEST_BYTES);
        const ext = extname(input.source).toLowerCase();
        if (ext !== '.csv' && ext !== '.xlsx')
            return deny();
        const regenerated = prepareTableCases(table, map, ext === '.csv' ? [readCsv(table)] : readXlsx(table, true), '2000-01-01T00:00:00.000Z');
        if (!Buffer.from(regenerated.entries.at(-1)?.bytes ?? []).equals(original))
            return deny('consumer-mapping-mismatch');
        const testCase = result.testcase.doc;
        if (testCase.kind !== 'TestCase')
            return deny();
        if (prepare) {
            emit({ outcome: 'draft', authorization: 'not-granted', caseAsset: {
                    ...testCase, review: { status: 'draft' }, automation: { status: 'automated', entry: 'table-core-plan.json' }, links: result.links,
                } });
            return ExitCode.Success;
        }
        const tableLink = getTableReviewLink(testCase);
        if (testCase.automation?.status !== 'automated' || testCase.automation.entry !== 'table-core-plan.json' ||
            !tableLink || tableLink.manifestDigest !== result.scope.manifestDigest || tableLink.configDigest !== result.scope.configDigest ||
            tableLink.scriptDigest !== result.scope.planDigest || hash([...tableLink.requiredAssertions].sort()) !== hash([...result.expected].sort()))
            return deny('consumer-case-review-required');
        const browser = describeTableConsumerBrowser();
        const material = {
            authority: 'ai-testops-table-consumer-v1', productVersion: ctx.version, productPins: productPins(),
            scope: result.scope, executionDigest: result.executionDigest, mappingDigest: digestTableBytes(map), browser,
            sourceCase: parseIntakeManifest(original).cases.find(row => row.caseId === input.caseId),
            gate: result.gate.doc, plan: JSON.parse(result.plan.toString('utf8')), config: JSON.parse(result.config.toString('utf8')),
            modes, evidence: { only: ['observation', 'failed-viewport-png'], observationMaxBytes: 4096, failurePngMaxBytes: 8 * 1024 * 1024,
                maxRunBytes: 16 * 1024 * 1024 + 16384 }, retries: 0, timeoutMs: 90000,
        };
        const reviewDigest = hash(material);
        if (review) {
            emit({ outcome: 'review-required', authorization: 'not-granted', browserStarted: false, reviewDigest, material });
            return ExitCode.Success;
        }
        if (!paths || !approval || signal?.aborted)
            return deny('independent-table-approval-required');
        const trust = parseTableTrust(loadReviewFile(paths.file, 8192), paths.uid);
        const grant = verifyTableGrant(loadReviewFile(checkedTableConsumerPath(root, approval), 8192), trust, reviewDigest, Date.now());
        const executed = await runSupervisedTableCore(input, {
            acquire: (_scope, digest) => {
                if (digest !== result.executionDigest || Date.now() >= grant.expiresAt || signal?.aborted ||
                    digestTableBytes(loadReviewFile(mapFile, 128 * 1024)) !== material.mappingDigest)
                    return Promise.resolve(null);
                consumedOrUnknown = true;
                return Promise.resolve({ executionDigest: digest, nonce: grant.nonce, round: grant.round, expiresAt: grant.expiresAt, ledgerDir: paths.ledgerDir,
                    assetReview: { reviewerId: grant.reviewerId, approvedAt: grant.approvedAt } });
            },
            openViewport: openTableConsumerViewport,
            launchBrowser: options => launchTableConsumerBrowser({ ...options, expectedBrowser: browser }),
        }, signal);
        const assessment = executed.assessment, gate = assessment.valid ? assessment.gate.outcome : 'blocked';
        emit({ outcome: gate === 'passed' ? 'passed' : 'blocked', runId: executed.runId, runDirectory: executed.dir, gate,
            authorization: 'round-used', round: grant.round, reviewDigest });
        return gate === 'passed' ? ExitCode.Success : ExitCode.Failure;
    }
    catch (error) {
        const code = error instanceof Error && /^(?:(?:consumer|table-browser)-[a-z-]+|independent-table-approval-required|xlsx-[a-z-]+)$/u.test(error.message)
            ? error.message : 'consumer-preflight-rejected';
        emit({ outcome: 'blocked', reason: code, roundConsumption: consumedOrUnknown ? 'check-ledger-do-not-retry' : 'not-started' });
        return ExitCode.Failure;
    }
}
