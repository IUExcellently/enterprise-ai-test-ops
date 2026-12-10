import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { parseArgs } from 'node:util';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { resolvePlaywright } from '../../adapters/playwright/index.js';
import { indexAssets } from '../../core/assets/index.js';
import { PLAN_MAX_BYTES } from '../../core/generation/plan.js';
import { makeWebFormalBinding } from '../../core/generation/web-formal-binding.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
const HELP = '用法：testops web-formal-review <plan.json> --assets <目录> --case <编号@版本> --gate <编号@版本> --target <本机合成地址> --viewport <宽x高> --operation <操作> [--viewport …] [--operation …] --rounds <1-3> --timeout-ms <毫秒> --evidence failure-screenshot [--json]\n'
    + '只读生成正式运行待审材料；不授权、不启动浏览器、不访问页面。\n';
/** 仅固定本次接入的内置观察器、合成协议客户端和已构建的 Playwright 入口，不声称是操作系统证明。 */
function runnerDigest() {
    const hash = createHash('sha256').update('ai-testops:web-formal-runner:v1\0');
    const files = ['adapters/playwright/declarative-web.js', 'adapters/playwright/declarative-web-templates.js',
        'adapters/playwright/synthetic-form.js', 'adapters/playwright/runner.js', 'adapters/playwright/reporter.js',
        'core/generation/web-round-authorization.js', 'adapters/fs-run-store/web-round-consumption.js',
        'core/assessment/web-viewport-evidence.js', 'core/run/web-evidence-policy.js', 'core/run/events.js',
        'adapters/fs-run-store/store.js', 'interfaces/cli/run.js'];
    for (const name of files) {
        const data = readFileSync(new URL('../../' + name, import.meta.url));
        hash.update(name + '\0' + data.byteLength + '\0').update(data);
    }
    return 'sha256:' + hash.digest('hex');
}
/** 供受信编排器重算；此函数只读，无执行授权。 */
export function assembleWebFormalReview(input) {
    const { file, assets, caseArg, gateArg, target, viewports, operations, rounds, timeoutMs } = input;
    const scan = scanAssetPath(assets);
    const material = indexAssets(scan);
    if (scan.mode !== 'collection' || !material.report.ok)
        throw new Error('assets-unverified');
    const pin = (kind, ref) => {
        const m = /^([a-z0-9-]+)@([1-9][0-9]{0,10})$/.exec(ref);
        if (!m)
            throw new Error('asset-reference-invalid');
        const version = Number(m[2]);
        const matches = material.documents.filter(e => e.kind === kind && e.document.id === m[1] && 'version' in e.document
            && e.document.version === version && !e.file.startsWith('runs/') && !e.file.includes('/snapshot/'));
        const d = matches[0];
        if (matches.length !== 1 || !d?.digest || !('review' in d.document) || d.document.review.status !== 'approved' ||
            (kind === 'TestCase' && (!('testType' in d.document) || d.document.testType !== 'ui')))
            throw new Error('approved-ui-assets-required');
        return { id: d.document.id, version, digest: d.digest };
    };
    const caseRef = pin('TestCase', caseArg), gateRef = pin('QualityGatePolicy', gateArg);
    const resolverPath = resolve(assets, 'package.json');
    const pw = resolvePlaywright(resolverPath);
    const require = createRequire(resolverPath);
    const core = require.resolve('playwright-core');
    const coreMeta = JSON.parse(readFileSync(require.resolve('playwright-core/package.json'), 'utf8'));
    // 对未做同一证据行为验证的依赖版本失败关闭，不能只复用 npm 语义版本范围。
    if (coreMeta.version !== '1.65.2' || pw.version !== coreMeta.version)
        throw new Error('unsupported-web-browser-engine');
    const raw = loadReviewFile(file, PLAN_MAX_BYTES);
    const binding = makeWebFormalBinding(raw, { target, viewports, caseRef, gateRef, playwrightVersion: pw.version,
        runnerDigest: runnerDigest(), timeoutMs, rounds, actorApprovedOperations: operations, evidence: 'failure-screenshot' });
    return { binding, raw, install: pw, core };
}
export function runWebFormalReview(argv, io) {
    let parsed;
    try {
        parsed = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: {
                assets: { type: 'string' }, case: { type: 'string' }, gate: { type: 'string' }, target: { type: 'string' }, viewport: { type: 'string', multiple: true },
                operation: { type: 'string', multiple: true }, rounds: { type: 'string' }, 'timeout-ms': { type: 'string' }, evidence: { type: 'string' },
                json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
            } });
    }
    catch {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    if (parsed.values.help) {
        io.stdout(HELP);
        return ExitCode.Success;
    }
    const [file, ...rest] = parsed.positionals;
    const { assets, case: caseArg, gate: gateArg, target, viewport, operation, rounds, evidence } = parsed.values;
    const timeout = parsed.values['timeout-ms'];
    if (!file || rest.length || !assets || !caseArg || !gateArg || !target || !viewport?.length || !operation?.length ||
        !rounds || !/^[1-3]$/.test(rounds) || !timeout || !/^[1-9][0-9]{3,5}$/.test(timeout) || evidence !== 'failure-screenshot') {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    const ops = operation.filter((v) => v === 'navigation' || v === 'fill-synthetic' || v === 'submit-synthetic');
    if (ops.length !== operation.length) {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    const write = (fields) => io.stdout(JSON.stringify({ reportVersion: 1, executed: false, browserStarted: false, ...fields }, null, parsed.values.json ? undefined : 2) + '\n');
    try {
        const { binding } = assembleWebFormalReview({ file, assets, caseArg, gateArg, target, viewports: viewport, operations: ops,
            rounds: Number(rounds), timeoutMs: Number(timeout) });
        write({ outcome: 'review-only', ...binding });
        return ExitCode.Success;
    }
    catch {
        write({ outcome: 'invalid-formal-review', authorization: 'not-granted', executionAuthorized: false });
        return ExitCode.Failure;
    }
}
