import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { arch, platform, release, tmpdir } from 'node:os';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';
import { parseArgs } from 'node:util';
import { hashFile, scanAssetPath, ScanTargetError } from '../../adapters/fs-asset-source/index.js';
import { readLocalLedger, RunDirectoryExistsError, RunStore } from '../../adapters/fs-run-store/index.js';
import { checkRunSpace } from '../../adapters/fs-run-store/volume-space.js';
import { executePlaywright, PlaywrightMissingError, resolvePlaywright, writeWrapperConfig } from '../../adapters/playwright/index.js';
import { createAssetId, indexAssets, prepareLedger, printable, } from '../../core/assets/index.js';
import { buildRunPlan, checkTargetEnvironment, configurationsOf, convertRun, grepForCases, parseReporterEvents, redactText, } from '../../core/run/index.js';
import { isWebFailurePng, isWebObservation, restrictWebResult, WEB_FAILURE_DESCRIPTION, WEB_OBSERVATION_DESCRIPTION, webAttachmentRole } from '../../core/run/web-evidence-policy.js';
import { isTableObservation, TABLE_OBSERVATION, TABLE_FAILURE, tableAttachmentRole } from '../../core/run/table-evidence.js';
import { engineAbortReason } from '../../core/run/events.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { makeDeclarativeWebTemplates } from '../../adapters/playwright/declarative-web-templates.js';
import { reserveWebRoundConsumption } from '../../adapters/fs-run-store/web-round-consumption.js';
import { verifyWebRoundApproval } from '../../core/generation/web-round-authorization.js';
import { checkWebViewportEvidence } from '../../core/assessment/web-viewport-evidence.js';
import { assembleWebFormalReview } from './web-formal-review.js';
import { makeDeclarativeApiTemplates } from '../../adapters/playwright/declarative-api.js';
import { reviewApiPlan } from '../../core/generation/api-plan.js';
import { loadReviewFile } from './review-bundle.js';
import { digestTableBytes, getTableReviewLink, parseIntakeManifest, validateTableCase, MAX_INTAKE_MANIFEST_BYTES } from "../../core/table-intake/review.js";
import { API_CONFIG, API_PROJECT, API_SOURCE, API_SPEC, apiReviewBinding } from './api-review-binding.js';
/** run --json 输出的格式版本，属于公开契约。 */
export const RUN_REPORT_VERSION = 1;
const STATUSES = ['Passed', 'Failed', 'Error', 'Blocked', 'Skipped', 'Not Run', 'Flaky'];
const DEFAULT_TIMEOUT_S = 1800;
const MAX_RETRIES = 3;
export const RUN_HELP = [
    '用法：',
    '  testops run <assets-dir> --playwright-config <file> --base-url <url> [选项]',
    '',
    '校验资产、检查用例映射后执行 Playwright 测试，把执行记录、运行快照和证据写入 <runs-dir>/<run-id>/。',
    '',
    '选项：',
    '  --playwright-config <file>  Playwright 配置文件（必需）；Playwright 从该文件所在项目解析',
    '  --base-url <url>            测试环境地址（必需），以 TESTOPS_BASE_URL 传给测试',
    '  --env <id>                  测试环境标识，默认 local；生产环境标识会被拒绝',
    '  --purpose <p>               exploratory（默认）或 formal；formal 要求 --gate 且用例均已批准',
    '  --table-manifest <file>     核验已审批原表来源、脚本及配置（首切片仅本机合成）',
    '  --gate <gate-id>            固定的质量门禁策略',
    '  --defect-ledger <file>      显式固定已审核、完整的本地项目缺陷台账（JSON）',
    '  --case <tc-id>              只执行指定用例，可重复',
    '  --project <name>            只使用指定的 Playwright 项目，可重复',
    '  --runs-dir <dir>            运行目录的上级目录，默认 <assets-dir>/runs',
    '  --retries <0-3>             失败重试次数，默认 0',
    `  --timeout <seconds>         整次执行的超时，默认 ${DEFAULT_TIMEOUT_S}`,
    '  --build-version <v>         被测对象版本；--build-revision <rev> 被测对象提交',
    '  --secret-env <NAME>         显式传给测试并在日志脱敏的环境变量，可重复；其他业务变量默认不继承',
    '  --declarative-api-plan <file>  正式运行本机合成 GET；使用内置配置和计划目标',
    '  --approved-sha256 <digest>    已人工批准的计划原始摘要，先用 api-plan --preview 查看',
    '  --api-review-preview     只读预览一个正式合成 API 运行的固定摘要；不批准、不加载配置',
    '  --reviewed-api <sha256>   操作者已有适用人工批准后才填入；不是身份认证或沙箱',
    '  --allow-unreviewed          探索运行允许执行未批准的用例',
    '  --json                      标准输出只包含一个 JSON 对象',
    '  -h, --help                  输出本帮助',
    '',
    '安全说明：被执行的脚本是你项目中的代码，在独立子进程中运行，有整体超时，但这不是代码沙箱，',
    '不限制脚本访问网络和文件系统。只执行你信任的脚本；AI 生成的脚本须先经人工审核。',
    '',
    '退出码：0 运行完成且全部执行记录为 Passed（只表示自动化测试通过，不代表门禁或业务验收通过）；',
    '        1 前置检查失败、运行中止、存在非 Passed 的执行记录或记录未通过校验；2 用法错误。',
    '',
].join('\n');
class UsageError extends Error {
}
function parseOptions(argv) {
    const { values, positionals } = parseArgs({
        args: [...argv],
        allowPositionals: true,
        strict: true,
        options: {
            'playwright-config': { type: 'string' },
            'base-url': { type: 'string' },
            env: { type: 'string' },
            purpose: { type: 'string' },
            gate: { type: 'string' },
            'table-manifest': { type: 'string' },
            'defect-ledger': { type: 'string' },
            case: { type: 'string', multiple: true },
            project: { type: 'string', multiple: true },
            'runs-dir': { type: 'string' },
            retries: { type: 'string' },
            timeout: { type: 'string' },
            'build-version': { type: 'string' },
            'build-revision': { type: 'string' },
            'secret-env': { type: 'string', multiple: true },
            'allow-unreviewed': { type: 'boolean' },
            'api-review-preview': { type: 'boolean' },
            'reviewed-api': { type: 'string' },
            'declarative-api-plan': { type: 'string' },
            'approved-sha256': { type: 'string' },
            json: { type: 'boolean' },
            help: { type: 'boolean', short: 'h' },
        },
    });
    if (values.help === true)
        return 'help';
    const [assets, ...extra] = positionals;
    if (assets === undefined)
        throw new UsageError('缺少资产目录');
    if (extra.length > 0)
        throw new UsageError(`多余的参数：${extra.map((e) => printable(e)).join(' ')}`);
    const config = values['playwright-config'];
    const baseUrl = values['base-url'];
    const declarativeFile = values['declarative-api-plan'];
    const approved = values['approved-sha256'];
    if (declarativeFile !== undefined || approved !== undefined) {
        if (!declarativeFile || !approved || !/^[a-f0-9]{64}$/.test(approved) || config !== undefined ||
            baseUrl !== undefined || values['reviewed-api'] !== undefined || values['api-review-preview'])
            throw new UsageError('正式声明式 API 需计划及其审核 SHA-256，且不能传入配置、目标或另一个 API 模式');
    }
    else {
        if (config === undefined)
            throw new UsageError('缺少 --playwright-config');
        if (baseUrl === undefined)
            throw new UsageError('缺少 --base-url');
    }
    const purpose = values.purpose ?? 'exploratory';
    if (purpose !== 'exploratory' && purpose !== 'formal')
        throw new UsageError('--purpose 只能是 exploratory 或 formal');
    const int = (text, name, min, max, fallback) => {
        if (text === undefined)
            return fallback;
        if (!/^\d{1,7}$/.test(text) || Number(text) < min || Number(text) > max)
            throw new UsageError(`${name} 必须是 ${min} 到 ${max} 之间的整数`);
        return Number(text);
    };
    const slugs = (list, name, pattern) => {
        for (const v of list ?? [])
            if (!pattern.test(v))
                throw new UsageError(`${name} 的值不合法：${printable(v, 80)}`);
        return [...(list ?? [])];
    };
    const env = values.env ?? 'local';
    slugs([env], '--env', /^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    if (values.gate !== undefined)
        slugs([values.gate], '--gate', /^gate-[a-z0-9]+(?:-[a-z0-9]+)*$/);
    const short = (v, name) => {
        if (v !== undefined && (v.length === 0 || v.length > 200))
            throw new UsageError(`${name} 长度必须在 1 到 200 之间`);
        return v;
    };
    const buildVersion = short(values['build-version'], '--build-version');
    const buildRevision = short(values['build-revision'], '--build-revision');
    const reviewedApi = values['reviewed-api'];
    const previewApi = values['api-review-preview'] === true;
    if ((reviewedApi !== undefined && !/^[0-9a-f]{64}$/.test(reviewedApi)) || (previewApi && reviewedApi !== undefined))
        throw new UsageError('审核摘要必须为 64 位小写十六进制，预览不能与执行同时使用');
    return {
        assets: resolve(assets),
        ...(values["table-manifest"] === undefined ? {} : { tableManifest: resolve(values["table-manifest"]) }),
        config: config === undefined ? '' : resolve(config),
        baseUrl: baseUrl ?? '',
        ...(declarativeFile && approved ? { declarative: { file: resolve(declarativeFile), approved } } : {}),
        env,
        purpose,
        ...(values.gate === undefined ? {} : { gate: values.gate }),
        ...(values['defect-ledger'] === undefined ? {} : { ledger: resolve(values['defect-ledger']) }),
        cases: slugs(values.case, '--case', /^tc-[a-z0-9]+(?:-[a-z0-9]+)*$/),
        projects: [...(values.project ?? (declarativeFile ? ['declarative-api'] : []))],
        runsDir: resolve(values['runs-dir'] ?? join(assets, 'runs')),
        retries: int(values.retries, '--retries', 0, MAX_RETRIES, 0),
        timeoutMs: int(values.timeout, '--timeout', 1, 86400, DEFAULT_TIMEOUT_S) * 1000,
        ...(buildVersion === undefined ? {} : { buildVersion }),
        ...(buildRevision === undefined ? {} : { buildRevision }),
        secretEnv: slugs(values['secret-env'], '--secret-env', /^[A-Za-z_][A-Za-z0-9_]{0,127}$/),
        allowUnreviewed: values['allow-unreviewed'] === true,
        previewApi,
        ...(reviewedApi === undefined ? {} : { reviewedApi }),
        json: values.json === true,
    };
}
/** 同一 ID 的最新版本；同版本有多份副本时优先取不在 runs/ 下的原始文件（作为快照来源）。 */
function latest(docs, kind, id, version) {
    const same = docs.filter((d) => d.kind === kind && d.document.id === id);
    const ver = (d) => ('version' in d.document ? d.document.version : 0);
    const max = Math.max(...same.map(ver));
    const top = same.filter((d) => ver(d) === (version ?? max));
    return top.find((d) => !d.file.startsWith('runs/') && !d.file.includes('/snapshot/')) ?? top[0];
}
// 不转发未知凭证或宿主的 Node 运行注入配置。两阶段共享相同的最小系统环境。
function runtimeEnv(names) {
    const keys = [
        'PATH', 'HOME', 'TMP', 'TEMP', 'TMPDIR', 'SystemRoot', 'WINDIR', 'SystemDrive', 'COMSPEC', 'PATHEXT',
        'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'LANG', 'LC_ALL', 'TZ', 'DISPLAY', 'PLAYWRIGHT_BROWSERS_PATH',
        ...names,
    ];
    const env = {};
    for (const key of keys)
        if (process.env[key] !== undefined)
            env[key] = process.env[key];
    return env;
}
const pinned = (d) => ({ id: d.document.id, version: 'version' in d.document ? d.document.version : 1, digest: d.digest ?? '' });
const isApproved = (d) => 'review' in d.document && d.document.review.status === 'approved';
const osName = () => ({ darwin: 'macos', win32: 'windows', linux: 'linux' })[platform()] ?? platform();
/**
 * run 子命令：参数、编排、输出与退出码。判断逻辑在核心层（core/run），文件与进程操作在适配层。
 * signal 用于收到 SIGINT/SIGTERM 时中止执行：已执行的结果照常写入，运行清单标为 aborted。
 */
export async function runRun(argv, ctx, io, signal) {
    let options;
    try {
        options = parseOptions(argv);
    }
    catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        io.stderr(`错误：${message}\n用法：testops run <assets-dir> --playwright-config <file> --base-url <url> [选项]\n运行 testops run --help 查看说明。\n`);
        return ExitCode.Usage;
    }
    if (options === 'help') {
        io.stdout(RUN_HELP);
        return ExitCode.Success;
    }
    const report = { ok: false, counts: Object.fromEntries(STATUSES.map((s) => [s, 0])), issues: [] };
    try {
        if (options.declarative)
            await executeDeclarative(options, report, signal);
        else
            await execute(options, report, signal);
    }
    catch (error) {
        report.issues.push({ stage: 'execution', severity: 'error', message: `内部错误：${error instanceof Error ? error.message : String(error)}` });
    }
    report.ok = (options.previewApi && report.apiReview !== undefined && report.issues.length === 0) || report.run?.state === 'completed' && !report.issues.some((i) => i.severity === 'error') && STATUSES.every((s) => s === 'Passed' || report.counts[s] === 0);
    if (options.json) {
        io.stdout(`${JSON.stringify({ reportVersion: RUN_REPORT_VERSION, tool: { name: ctx.name, version: ctx.version }, ...report }, null, 2)}\n`);
    }
    else {
        io.stdout(toText(report));
    }
    return report.ok ? ExitCode.Success : ExitCode.Failure;
}
function toText(r) {
    const lines = r.issues.map((i) => `${i.severity === 'error' ? '错误' : '警告'}  [${i.stage}] ${printable(i.message, 2000)}`);
    if (r.apiReview && !r.run) {
        lines.push('审核材料（不批准、不执行）：' + JSON.stringify(r.apiReview));
        return lines.join('\n') + '\n';
    }
    if (r.run) {
        lines.push(`运行 ${r.run.id}（${r.run.purpose}）：${r.run.state === 'completed' ? '已完成' : r.run.state === 'aborted' ? '已中止' : '进行中'}，目录 ${r.run.dir}`);
        lines.push(`执行记录：${STATUSES.map((s) => `${s} ${r.counts[s]}`).join('，')}`);
    }
    else {
        lines.push('没有创建运行。');
    }
    lines.push(`结果：${r.ok ? '自动化测试全部通过' : '未全部通过'}（不代表质量门禁或业务验收通过）。`);
    return `${lines.join('\n')}\n`;
}
const DECLARATIVE_PLAN = 'approved-plan.json';
const DECLARATIVE_SPEC = 'declarative-api.spec.mjs';
const OBSERVATION = 'Playwright 附件 declarative-api-observations（已按规则脱敏）';
async function executeDeclarative(o, report, signal) {
    const fail = (message) => report.issues.push({ stage: 'preflight', severity: 'error', message });
    const request = o.declarative;
    const caseId = o.cases[0];
    if (!caseId || o.cases.length !== 1 || o.projects.length !== 1 || o.projects[0] !== 'declarative-api' ||
        o.purpose !== 'formal' || !o.gate || o.env !== 'local' || o.retries !== 0 || o.secretEnv.length ||
        o.allowUnreviewed || o.ledger || o.timeoutMs > 180_000 || !existsSync(o.assets) || !existsSync(o.runsDir) ||
        !statSync(o.runsDir).isDirectory() || signal?.aborted) {
        fail('声明式 API 需本机合成、正式、单用例、门禁、独立现有运行目录、显式超时不超过 180 秒，不允许重试或凭证');
        return;
    }
    const assetRoot = realpathSync(o.assets);
    const runRoot = realpathSync(o.runsDir);
    if (runRoot === assetRoot || runRoot.startsWith(assetRoot + sep)) {
        fail('声明式 API 正式运行目录不能在资产目录内');
        return;
    }
    let raw;
    let plan;
    try {
        raw = loadReviewFile(request.file, 16_384);
        plan = reviewApiPlan(raw);
    }
    catch {
        fail('无法读取或核验声明式 API 计划');
        return;
    }
    if (plan.sha256 !== request.approved) {
        fail('审核摘要与实际计划不一致');
        return;
    }
    const anchor = join(assetRoot, 'package.json');
    const install = resolvePlaywright(anchor);
    const playwrightModule = createRequire(anchor).resolve('@playwright/test');
    const adapterPath = fileURLToPath(new URL('../../adapters/playwright/declarative-api.js', import.meta.url));
    const templates = makeDeclarativeApiTemplates({ adapterPath, caseId, approvedSHA256: plan.sha256 });
    const work = mkdtempSync(join(tmpdir(), 'testops-declarative-api-'));
    try {
        const config = join(work, 'declarative-api.config.mjs');
        writeFileSync(config, templates.config, { flag: 'wx', mode: 0o600 });
        writeFileSync(join(work, DECLARATIVE_PLAN), raw, { flag: 'wx', mode: 0o600 });
        const moduleImport = "import { test, expect } from '@playwright/test';";
        if (!templates.wrapper.includes(moduleImport))
            throw new Error('声明式 API 模板导入不兼容');
        writeFileSync(join(work, DECLARATIVE_SPEC), templates.wrapper.replace(moduleImport, 'import playwright from ' + JSON.stringify(pathToFileURL(playwrightModule).href) + '; const { test, expect } = playwright;'), { flag: 'wx', mode: 0o600 });
        await execute({ ...o, config, baseUrl: plan.plan.target }, report, signal, {
            install, planDigest: 'sha256:' + plan.sha256, planBytes: raw.byteLength, adapter: { path: 'declarative-api.js', ...hashFile(adapterPath) },
        });
    }
    finally {
        rmSync(work, { recursive: true, force: true });
    }
}
/** 仅由私有、可核验的监督器调用；不在公开 CLI 中暴露。监督器必须持有自建的冻结夹具，不得把 URL 或自报 JSON 视为证明。 */
export async function runSupervisedWeb(input, authority, signal) {
    const report = { ok: false, counts: Object.fromEntries(STATUSES.map(s => [s, 0])), issues: [] };
    const fail = (message) => report.issues.push({ stage: 'preflight', severity: 'error', message });
    try {
        const assets = realpathSync(input.assets), runsDir = realpathSync(input.runsDir);
        if (signal?.aborted || !statSync(runsDir).isDirectory() || runsDir === assets || runsDir.startsWith(assets + sep)) {
            fail('Web 正式运行需独立现有证据目录');
            return report;
        }
        const { binding, install, raw, core } = assembleWebFormalReview({ ...input, assets });
        const grant = await authority.acquire(binding);
        if (!grant || signal?.aborted || !/^sha256:[0-9a-f]{64}$/.test(grant.fixtureDigest) || !grant.ownsExactListener(binding.target, grant.fixtureDigest)) {
            fail('没有核验 Web 执行授权和新启动夹具的归属');
            return report;
        }
        const assertStillBound = () => {
            try {
                return grant.ownsExactListener(binding.target, grant.fixtureDigest) &&
                    (() => {
                        const current = assembleWebFormalReview({ ...input, assets });
                        return current.core === core && current.binding.executionDigest === binding.executionDigest;
                    })();
            }
            catch {
                return false;
            }
        };
        const destinationDigest = 'sha256:' + createHash('sha256').update('ai-testops:web-output-directory:v1\0').update(runsDir).digest('hex');
        const checkGrant = () => verifyWebRoundApproval({ binding, approvalBytes: grant.approvalBytes, round: grant.round, now: Date.now(),
            fixtureDigest: grant.fixtureDigest, destinationDigest });
        checkGrant();
        const ledgerDir = realpathSync(grant.ledgerDir);
        if (ledgerDir === assets || ledgerDir.startsWith(assets + sep) || ledgerDir === runsDir || ledgerDir.startsWith(runsDir + sep)) {
            fail('轮次账本不能由本次资产和运行目录控制');
            return report;
        }
        if (!assertStillBound()) {
            fail('Web 审核范围在执行前变化');
            return report;
        }
        const adapterPath = fileURLToPath(new URL('../../adapters/playwright/declarative-web.js', import.meta.url));
        const playwrightPath = core;
        const templates = makeDeclarativeWebTemplates({ adapterPath, playwrightPath, target: binding.target, caseId: binding.caseRef.id,
            planSha256: binding.review.planDigest, viewports: binding.configurations, timeoutMs: binding.budget.timeoutMs });
        const work = mkdtempSync(join(tmpdir(), 'testops-supervised-web-'));
        try {
            const config = join(work, 'declarative-web.config.mjs');
            writeFileSync(config, templates.config, { flag: 'wx', mode: 0o600 });
            writeFileSync(join(work, 'declarative-web.spec.mjs'), templates.wrapper, { flag: 'wx', mode: 0o600 });
            writeFileSync(join(work, 'approved-web-plan.json'), raw, { flag: 'wx', mode: 0o600 });
            const authorizeRound = () => {
                if (signal?.aborted || !assertStillBound())
                    throw new Error('web-round-drift');
                const request = checkGrant();
                reserveWebRoundConsumption(ledgerDir, request.roundKey, binding.executionDigest);
            };
            await execute({ assets, config, baseUrl: binding.target, env: 'local', purpose: 'formal', gate: binding.gateRef.id, cases: [binding.caseRef.id],
                projects: binding.configurations.map(x => x.id), runsDir, retries: 0, timeoutMs: binding.budget.timeoutMs,
                secretEnv: [], allowUnreviewed: false, previewApi: false, json: true }, report, signal, undefined, { install, binding, planBytes: raw.byteLength, assertStillBound, fixtureDigest: grant.fixtureDigest, authorizeRound });
        }
        finally {
            rmSync(work, { recursive: true, force: true });
        }
        report.ok = report.run?.state === 'completed' && !report.issues.some(i => i.severity === 'error') &&
            STATUSES.every(key => key === 'Passed' || report.counts[key] === 0);
    }
    catch {
        fail('Web 正式运行条件、授权或执行证据无法核验');
    }
    return report;
}
async function execute(o, report, signal, declarative, web) {
    const fail = (message, stage = 'preflight') => report.issues.push({ stage, severity: 'error', message });
    // 1. 资产校验
    let index;
    try {
        const scan = scanAssetPath(o.assets);
        if (scan.mode !== 'collection')
            return void fail('资产路径必须是目录');
        index = indexAssets(scan);
    }
    catch (error) {
        if (error instanceof ScanTargetError)
            return void fail(error.message);
        throw error;
    }
    for (const i of index.report.issues.filter((x) => x.severity === 'error'))
        fail(`资产校验：${i.file} [${i.code}] ${i.message}`);
    if (!index.report.ok)
        return;
    const docs = index.documents;
    // 2. 测试环境
    for (const p of checkTargetEnvironment(o.env, o.baseUrl))
        fail(p);
    if (!existsSync(o.config) || !statSync(o.config).isFile())
        fail(`Playwright 配置文件不存在：${o.config}`);
    if (report.issues.length > 0)
        return;
    const selectedTable = docs.some(d => d.document.kind === "TestCase" && d.document.origin.importedFrom?.system === "local-table" &&
        (!o.cases.length || o.cases.includes(d.document.id)));
    let reviewedTable;
    const loadTable = () => {
        if (!o.tableManifest || o.cases.length !== 1 || o.projects.length < 1 || o.projects.length > 4 || o.retries || o.secretEnv.length ||
            o.purpose !== "formal" || o.env !== "local" || o.allowUnreviewed || o.timeoutMs > 90000 || web || declarative || o.previewApi || o.reviewedApi)
            throw Error("table-review");
        const target = new URL(o.baseUrl);
        if (target.protocol !== "http:" || target.hostname !== "127.0.0.1" || !target.port || target.pathname !== "/" ||
            target.username || target.password || target.search || target.hash || !o.gate)
            throw Error("table-target");
        const current = indexAssets(scanAssetPath(o.assets));
        if (!current.report.ok)
            throw Error("table-assets");
        const tc = latest(current.documents, "TestCase", o.cases[0]);
        const gate = latest(current.documents, "QualityGatePolicy", o.gate);
        const tcDoc = tc?.document;
        if (!tc || !tc.digest || tcDoc?.kind !== "TestCase" || !gate || !isApproved(tc) || !isApproved(gate) ||
            tcDoc.automation?.status !== "automated" || !tcDoc.automation.entry)
            throw Error("table-approval");
        const entry = tcDoc.automation.entry;
        const manifest = parseIntakeManifest(loadReviewFile(o.tableManifest, MAX_INTAKE_MANIFEST_BYTES));
        const row = manifest.cases.find(r => r.caseId === tcDoc.id);
        const links = getTableReviewLink(tcDoc);
        if (!row || !links || manifest.digest !== links.manifestDigest)
            throw Error("table-origin");
        const asserted = validateTableCase(tcDoc, row);
        if (asserted.length !== links.requiredAssertions.length || asserted.some(k => !links.requiredAssertions.includes(k)))
            throw Error("table-assertion-links");
        const configDigest = digestTableBytes(loadReviewFile(o.config, 512 * 1024));
        const scriptDigest = digestTableBytes(loadReviewFile(join(dirname(o.config), ...entry.split("/")), 512 * 1024));
        if (configDigest !== links.configDigest || scriptDigest !== links.scriptDigest || entry === basename(o.config))
            throw Error("table-digest");
        return { manifestDigest: manifest.digest, configDigest, scriptDigest, entry, caseId: tcDoc.id, caseDigest: tc.digest };
    };
    if (o.tableManifest || selectedTable && o.purpose === "formal") {
        try {
            reviewedTable = loadTable();
        }
        catch {
            return void fail("表格正式执行预检拒绝：需要本机合成目标、明确单用例与视口项目、已审核资产，且原表清单、脚本和配置摘要一致；未加载 Playwright 配置。");
        }
        return void fail("表格正式模式暂停：Playwright Test 会写未经批准的失败摘要，待受信 Core 工作器验收；未加载 Playwright 配置。");
    }
    // 3. 解析 Playwright
    let pw;
    try {
        pw = web?.install ?? declarative?.install ?? resolvePlaywright(o.config);
    }
    catch (error) {
        if (error instanceof PlaywrightMissingError)
            return void fail(error.message);
        throw error;
    }
    const configDir = dirname(o.config);
    const apiMode = o.previewApi || o.reviewedApi !== undefined;
    if (basename(o.config) === API_CONFIG && !apiMode)
        return void fail('正式 API 桥接需要显式审核模式');
    const caseId = o.cases[0];
    let recheck;
    if (apiMode) {
        const assetRoot = realpathSync(o.assets);
        if (o.purpose !== 'formal' || o.cases.length !== 1 || !caseId || o.projects.length !== 1 || o.projects[0] !== API_PROJECT ||
            !o.gate || o.retries !== 0 || o.secretEnv.length || o.allowUnreviewed || o.ledger || o.env !== 'local' || o.timeoutMs > 180_000 ||
            !existsSync(o.runsDir) || [o.runsDir, realpathSync(o.runsDir)].some(dir => dir === assetRoot || dir.startsWith(assetRoot + sep))) {
            return void fail('审核 API 需本机合成、正式、单用例单配置、明确策略、无重试或凭证、独立现有运行目录、超时不超过 180 秒');
        }
        const gateId = o.gate;
        const chosen = latest(docs, 'TestCase', caseId);
        const policy = latest(docs, 'QualityGatePolicy', gateId);
        if (!chosen || !policy || chosen.document.testType !== 'api' ||
            (!o.previewApi && (!isApproved(chosen) || !isApproved(policy))))
            return void fail('缺少 API 用例或适用的门禁审核');
        recheck = () => {
            const current = indexAssets(scanAssetPath(o.assets));
            if (!current.report.ok)
                throw new Error('api-assets-invalid');
            return apiReviewBinding({ config: o.config, target: o.baseUrl, caseId, gateId, playwright: pw, assets: current.documents, timeoutMs: o.timeoutMs });
        };
        try {
            const info = recheck();
            if (!o.previewApi && info.sha256 !== o.reviewedApi)
                return void fail('审核摘要与实际输入不一致');
            report.apiReview = info;
        }
        catch {
            return void fail('无法核验正式 API 审核材料');
        }
        if (o.previewApi)
            return;
    }
    const apiReview = report.apiReview;
    const apiEnv = apiReview ? { TESTOPS_REVIEWED_API_SOURCE_SHA256: apiReview.sourceSHA256 } : {};
    const reviewDrift = () => {
        if (web)
            return !web.assertStillBound();
        if (reviewedTable) {
            try {
                return JSON.stringify(loadTable()) !== JSON.stringify(reviewedTable);
            }
            catch {
                return true;
            }
        }
        if (!apiReview)
            return false;
        try {
            return recheck?.().sha256 !== apiReview.sha256;
        }
        catch {
            return true;
        }
    };
    // 4. 列出测试并检查映射（临时目录，前置检查通过前不创建运行目录）
    const spaceIssue = checkRunSpace(tmpdir(), o.runsDir);
    if (spaceIssue)
        return void fail(spaceIssue);
    const listDir = mkdtempSync(join(tmpdir(), 'testops-list-'));
    let begin;
    try {
        const eventsFile = join(listDir, 'events.jsonl');
        const wrapper = web ? '' : writeWrapperConfig(listDir, o.config, { outputDir: join(listDir, 'out'), retries: 0 });
        const listed = await executePlaywright({
            cli: web ? join(configDir, 'declarative-web.spec.mjs') : pw.cli,
            cwd: configDir,
            args: web ? ['--list'] : ['test', '-c', wrapper, '--list'],
            env: { ...runtimeEnv(o.secretEnv), TESTOPS_REPORTER_OUTPUT: eventsFile, TESTOPS_BASE_URL: o.baseUrl },
            timeoutMs: 120_000,
            ...(signal ? { signal } : {}),
        });
        const parsed = existsSync(eventsFile) ? parseReporterEvents(readFileSync(eventsFile, 'utf8')) : { events: [], rejected: 0 };
        begin = parsed.events.find((e) => e.type === 'begin');
        if (!begin || ((declarative || web) && listed.code !== 0)) {
            const detail = web ? '受信工作器未交付有效的计划列表' : redactText(listed.output.trim().split('\n').slice(-20).join('\n'), secretValues(o));
            return void fail(`无法列出 Playwright 测试（退出码 ${String(listed.code)}）：${detail}`);
        }
    }
    finally {
        rmSync(listDir, { recursive: true, force: true });
    }
    const caseDocs = [...new Set(docs.filter((d) => d.kind === 'TestCase').map((d) => d.document.id))].map((id) => latest(docs, 'TestCase', id)).filter((d) => !!d);
    const candidates = caseDocs.map((d) => {
        const tc = d.document;
        return { id: tc.id, version: tc.version, digest: d.digest ?? '', automated: tc.automation?.status === 'automated', approved: isApproved(d) };
    });
    const plan = buildRunPlan(candidates, begin.tests, begin.projects, o.cases, o.projects);
    for (const p of plan.problems)
        fail(`用例映射：${p}`);
    if ((apiReview || declarative) && (begin.tests.length !== 1 || plan.items.length !== 1 || plan.projects.length !== 1))
        fail('审核 API 配置必须只发现一个用例和一个项目');
    if (web && (begin.tests.length !== web.binding.configurations.length || plan.items.length !== 1 ||
        plan.projects.length !== web.binding.configurations.length))
        fail('正式 Web 发现的项目或用例不匹配');
    // 5. 审核与门禁
    let gateDoc;
    if (o.gate !== undefined) {
        gateDoc = latest(docs, 'QualityGatePolicy', o.gate);
        if (!gateDoc)
            fail(`门禁策略 ${o.gate} 不存在`);
    }
    if (o.purpose === 'formal') {
        if (!gateDoc)
            fail('正式运行必须用 --gate 固定质量门禁策略');
        else if (!isApproved(gateDoc))
            fail(`正式运行的门禁策略 ${o.gate ?? ''} 未批准`);
        if (declarative && latest(docs, 'TestCase', o.cases[0])?.document?.testType !== 'api')
            fail('声明式 API 正式运行要求已审核的 API 用例');
        if (plan.unreviewed.length > 0)
            fail(`正式运行只能执行已批准的用例，以下用例未批准：${plan.unreviewed.join(', ')}`);
    }
    else if (plan.unreviewed.length > 0 && !o.allowUnreviewed) {
        fail(`以下用例未批准，探索运行需要 --allow-unreviewed 才能执行：${plan.unreviewed.join(', ')}`);
    }
    if (web) {
        const tc = latest(docs, 'TestCase', web.binding.caseRef.id);
        if (!tc || !gateDoc || pinned(tc).digest !== web.binding.caseRef.digest || pinned(tc).version !== web.binding.caseRef.version ||
            pinned(gateDoc).digest !== web.binding.gateRef.digest || pinned(gateDoc).version !== web.binding.gateRef.version ||
            tc.document.testType !== 'ui')
            fail('正式 Web 审核资产与实际固定版本不符');
        const actual = configurationsOf(begin.projects, plan.projects, { name: osName(), version: `${release()} ${arch()}` });
        if (actual.length !== web.binding.configurations.length || web.binding.configurations.some(w => {
            const cfg = actual.find(x => x.id === w.id);
            return cfg?.viewport?.width !== w.width || cfg?.viewport?.height !== w.height;
        }))
            fail('正式 Web 实际视口不符');
    }
    // 6. 基线：用例覆盖的验收标准及其需求
    const chosenCases = plan.items.map((i) => caseDocs.find((d) => d.document.id === i.caseId)).filter((d) => !!d);
    const resolveRefs = (kind, refs) => {
        const unique = new Map();
        for (const ref of refs) {
            const doc = latest(docs, kind, ref.id, ref.version);
            if (!doc || (ref.digest !== undefined && doc.digest !== ref.digest)) {
                fail('无法解析基线引用：' + ref.id);
                continue;
            }
            // 门禁策略用稳定 ID 计数；同一运行不能把同 ID 的不同版本合并成覆盖。
            const previous = unique.get(doc.document.id);
            if (previous && pinned(previous).version !== pinned(doc).version) {
                fail('同一运行固定了不同版本：' + ref.id + '；请拆分运行');
                continue;
            }
            unique.set(doc.document.id, doc);
        }
        return [...unique.values()];
    };
    const acDocs = resolveRefs('AcceptanceCriterion', chosenCases.flatMap((d) => d.document.covers));
    const reqDocs = resolveRefs('Requirement', acDocs.map((d) => d.document.requirement));
    // 7. 脚本摘要：脚本必须位于 Playwright 配置目录内
    const plannedTestIds = new Set(plan.items.flatMap((i) => [...i.tests.values()]));
    const scriptFiles = [...new Set(begin.tests.filter((t) => plannedTestIds.has(t.id)).map((t) => t.file))].sort();
    // 比较真实路径：Playwright 报告的是解析过符号链接的路径（例如 macOS 上 /var 实际是 /private/var）
    const realConfigDir = realpathSync(configDir);
    const scripts = scriptFiles.flatMap((file) => {
        const rel = relative(realConfigDir, realpathSync(file));
        if (rel === '' || rel.startsWith('..') || rel.includes(`..${sep}`) || resolve(rel) === rel) {
            fail(`脚本 ${file} 不在 Playwright 配置目录内`);
            return [];
        }
        return [{ path: rel.split(sep).join('/'), ...hashFile(file) }];
    });
    if (reviewedTable && (scripts.length !== 1 || scripts[0]?.path !== reviewedTable.entry ||
        scripts[0]?.digest !== reviewedTable.scriptDigest || plan.items.length !== 1 ||
        plan.items[0]?.caseId !== reviewedTable.caseId || plan.projects.length !== o.projects.length))
        fail("实际发现表格脚本、用例或视口项目与审核不符");
    if (apiReview && (scripts.length !== 1 || scripts[0]?.path !== API_SPEC))
        fail('实际发现的脚本不是已审核桥接');
    if (web && (scripts.length !== 1 || scripts[0]?.path !== 'declarative-web.spec.mjs'))
        fail('实际发现的脚本不是内置 Web 桥接');
    if (declarative && (scripts.length !== 1 || scripts[0]?.path !== DECLARATIVE_SPEC))
        fail('实际发现的脚本不是内置声明式桥接');
    if (report.issues.some((i) => i.severity === 'error'))
        return;
    if (reviewDrift())
        return void fail('审核材料在发现测试后发生变化');
    const projectId = chosenCases.map((d) => d.document.project).find((p) => typeof p === 'string');
    const startedAt = new Date().toISOString();
    let defectLedger;
    if (o.ledger !== undefined) {
        try {
            defectLedger = prepareLedger(readLocalLedger(o.ledger), projectId, startedAt);
        }
        catch (error) {
            const reason = error instanceof Error && /^ledger-[a-z, -]+$/.test(error.message) ? error.message : 'ledger-unreadable';
            return void fail('缺陷台账不能固定：' + reason);
        }
    }
    if (reviewDrift())
        return void fail('实际执行前审核材料发生变化');
    if (web) {
        try {
            web.authorizeRound();
        }
        catch {
            return void fail('Web 授权无效、已占用或已漂移');
        }
    }
    // 8. 创建运行目录与快照
    const runId = createAssetId('TestRun');
    let store;
    try {
        store = RunStore.create(o.runsDir, runId);
    }
    catch (error) {
        if (error instanceof RunDirectoryExistsError)
            return void fail(error.message);
        throw error;
    }
    const program = { type: 'program', id: 'ai-testops', tool: `playwright ${pw.version}` };
    const pinnedDocs = [...chosenCases, ...acDocs, ...reqDocs, ...(gateDoc ? [gateDoc] : [])];
    for (const d of pinnedDocs) {
        const ext = extname(d.file);
        store.copyNew(join(o.assets, ...d.file.split('/')), `snapshot/${d.document.id}@${pinned(d).version}${ext}`);
    }
    const manifest = {
        schemaVersion: 1,
        kind: 'TestRun',
        id: runId,
        ...(projectId ? { project: projectId } : {}),
        title: 'Playwright 测试运行',
        purpose: o.purpose,
        state: 'running',
        createdAt: startedAt,
        startedAt,
        recordedBy: program,
        trigger: { type: process.env['CI'] ? 'ci' : 'manual', by: { type: 'program', id: 'testops-cli' } },
        ...(o.buildVersion || o.buildRevision ? { build: { ...(o.buildVersion ? { version: o.buildVersion } : {}), ...(o.buildRevision ? { revision: o.buildRevision } : {}) } } : {}),
        environment: { id: o.env, baseUrl: o.baseUrl },
        configurations: nonEmpty(configurationsOf(begin.projects, plan.projects, { name: osName(), version: `${release()} ${arch()}` })),
        plan: nonEmpty(plan.items.map((i) => ({ testCase: pinned(chosenCases.find((d) => d.document.id === i.caseId)), configurations: nonEmpty([...i.tests.keys()].sort()) }))),
        baseline: {
            ...(defectLedger ? { defectLedger } : {}),
            ...(gateDoc ? { qualityGatePolicy: pinned(gateDoc) } : {}),
            ...(reqDocs.length ? { requirements: reqDocs.map(pinned) } : {}),
            ...(acDocs.length ? { acceptanceCriteria: acDocs.map(pinned) } : {}),
        },
        execution: { engine: { name: 'playwright', version: pw.version },
            scripts: apiReview ? [...scripts, { path: API_SOURCE, digest: 'sha256:' + apiReview.sourceSHA256,
                    size: apiReview.files.find((file) => file.name === API_SOURCE)?.bytes ?? 0 }]
                : declarative ? [...scripts, declarative.adapter, { path: DECLARATIVE_PLAN, digest: declarative.planDigest, size: declarative.planBytes }] : web ? [...scripts, { path: 'approved-web-plan.json', digest: 'sha256:' + web.binding.review.planDigest, size: web.planBytes }]
                    : reviewedTable ? [...scripts, { path: basename(o.config), ...hashFile(o.config) }] : scripts,
            ...(web ? { declarativeWeb: { planDigest: 'sha256:' + web.binding.review.planDigest,
                    reviewDigest: 'sha256:' + web.binding.reviewDigest, executionDigest: web.binding.executionDigest } } : {}),
            ...(declarative ? { declarativeApi: { planDigest: declarative.planDigest } } : {}),
            ...(apiReview ? { reviewedApi: {
                    bindingDigest: 'sha256:' + apiReview.sha256, bundleDigest: 'sha256:' + apiReview.bundleSHA256,
                    sourceDigest: 'sha256:' + apiReview.sourceSHA256,
                } } : {}),
            retries: o.retries, timeoutMs: o.timeoutMs,
        },
        ...(apiReview ? { labels: ['reviewed-synthetic-api'] } : declarative ? { labels: ['declarative-api-plan'] } : web ? { labels: ['declarative-web-plan'] } : {}),
    };
    const manifestPath = `${runId}.json`;
    store.writeNew(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    report.run = { id: runId, dir: store.dir, state: 'running', purpose: o.purpose };
    if (apiReview)
        store.writeNew('api-review-binding.txt', JSON.stringify(apiReview, null, 2) + '\n');
    if (declarative)
        store.writeNew('declarative-api-binding.txt', JSON.stringify({
            planDigest: declarative.planDigest, adapterDigest: declarative.adapter.digest, planBytes: declarative.planBytes,
        }, null, 2) + '\n');
    if (web)
        store.writeNew('declarative-web-binding.txt', JSON.stringify({
            executionDigest: web.binding.executionDigest, runnerDigest: web.binding.runnerDigest, fixtureDigest: web.fixtureDigest,
            evidencePolicyDigest: web.binding.evidencePolicyDigest,
        }, null, 2) + '\n');
    // 9. 执行
    const workDir = join(store.dir, '.work');
    const outputDir = join(workDir, 'test-results');
    const eventsFile = join(workDir, 'events.jsonl');
    try {
        store.writeNew('.work/events.jsonl', '');
        const browserTmp = join(workDir, 'browser-tmp');
        if (web || reviewedTable) {
            mkdirSync(browserTmp, { mode: 0o700 });
            mkdirSync(outputDir, { mode: 0o700 });
        }
        const wrapper = web ? '' : writeWrapperConfig(workDir, o.config, { outputDir, retries: o.retries });
        const outcome = web && !web.assertStillBound()
            ? { code: null, signal: null, timedOut: false, cancelled: false, output: '' }
            : await executePlaywright({
                cli: web ? join(configDir, 'declarative-web.spec.mjs') : pw.cli,
                cwd: configDir,
                args: web ? ['--execute'] : ['test', '-c', wrapper, '--grep', grepForCases(plan.items.map((i) => i.caseId)), ...plan.projects.flatMap((p) => ['--project', p])],
                env: { ...runtimeEnv(o.secretEnv), ...apiEnv, ...(web || reviewedTable ? { TESTOPS_WEB_ARTIFACT_ROOT: outputDir, TMPDIR: browserTmp, TMP: browserTmp, TEMP: browserTmp } : {}),
                    TESTOPS_REPORTER_OUTPUT: eventsFile, TESTOPS_BASE_URL: o.baseUrl, TESTOPS_RUN_ID: runId },
                timeoutMs: o.timeoutMs,
                ...(signal ? { signal } : {}),
            });
        const { events, rejected } = parseReporterEvents(readFileSync(eventsFile, 'utf8'));
        for (const e of events)
            if (e.type === 'error')
                report.issues.push({ stage: 'execution', severity: 'error', message: `Playwright 报告全局错误：${redactText(e.message, secretValues(o)).slice(0, 2000)}` });
        let abortMessage = engineAbortReason(events, rejected, outcome.code, outcome.signal, plannedTestIds);
        if (reviewDrift())
            abortMessage = '审核材料在执行中发生变化';
        if (outcome.timedOut)
            abortMessage = `整次执行超过 ${o.timeoutMs / 1000} 秒，已终止进程组`;
        else if (outcome.cancelled)
            abortMessage = '收到中止信号，已终止进程组';
        if (abortMessage)
            fail(abortMessage, 'execution');
        // 10. 执行记录与证据
        const results = new Map();
        let deniedTableEvidence = 0;
        const tablePaths = new Set();
        let deniedWebEvidence = web && outcome.output.trim() ? 1 : 0;
        const permittedFiles = new Set();
        for (const e of events)
            if (e.type === 'testEnd') {
                if (!plannedTestIds.has(e.testId)) {
                    if (web)
                        deniedWebEvidence++;
                    if (reviewedTable)
                        deniedTableEvidence++;
                    continue;
                }
                let result = e.result;
                if (web) {
                    const { denied, result: bounded } = restrictWebResult(result);
                    deniedWebEvidence += denied;
                    const configuration = begin.tests.find(t => t.id === e.testId)?.project;
                    const approved = web.binding.configurations.find(v => v.id === configuration);
                    result = { ...bounded, attachments: bounded.attachments.filter(a => {
                            const role = webAttachmentRole(a, result.status === 'failed');
                            const leaf = role === 'observation' ? 'declarative-web-observations.json' : 'approved-web-failure.png';
                            if (!role || !approved || a.path !== join(outputDir, approved.id, leaf) || permittedFiles.has(a.path)) {
                                deniedWebEvidence++;
                                return false;
                            }
                            permittedFiles.add(a.path);
                            return true;
                        }) };
                }
                if (reviewedTable) {
                    deniedTableEvidence += Number(!!result.stdout) + Number(!!result.stderr) + (result.deniedEvidence ?? 0);
                    const roles = new Set();
                    result = { ...result, stdout: "", stderr: "", attachments: result.attachments.filter(a => {
                            const role = tableAttachmentRole(a, result.status);
                            if (!role || roles.has(role) || tablePaths.has(a.path) || !a.path.startsWith(outputDir + sep)) {
                                deniedTableEvidence++;
                                return false;
                            }
                            roles.add(role);
                            tablePaths.add(a.path);
                            return true;
                        }) };
                }
                results.set(e.testId, [...(results.get(e.testId) ?? []), result]);
            }
        if (web && existsSync(outputDir)) {
            // 不跟随任何链接，也不打开未知文件；临时目录里未申报的文件同样阻断门禁。
            try {
                const expectedRoot = join(realpathSync(workDir), 'test-results');
                if (realpathSync(outputDir) !== expectedRoot)
                    throw new Error();
                for (const slot of readdirSync(outputDir, { withFileTypes: true })) {
                    if (!slot.isDirectory() || !web.binding.configurations.some(c => c.id === slot.name)) {
                        deniedWebEvidence++;
                        continue;
                    }
                    const dir = join(outputDir, slot.name);
                    for (const entry of readdirSync(dir, { withFileTypes: true })) {
                        if (!entry.isFile() || !permittedFiles.has(join(dir, entry.name)))
                            deniedWebEvidence++;
                    }
                }
            }
            catch {
                deniedWebEvidence++;
            }
        }
        if (reviewedTable && existsSync(outputDir)) {
            try {
                if (realpathSync(outputDir) !== join(realpathSync(workDir), "test-results"))
                    throw Error();
                const walk = (dir, depth) => {
                    if (depth > 3) {
                        deniedTableEvidence++;
                        return;
                    }
                    for (const entry of readdirSync(dir, { withFileTypes: true })) {
                        const file = join(dir, entry.name);
                        if (entry.isDirectory())
                            walk(file, depth + 1);
                        else if (!entry.isFile() || !tablePaths.has(file) && !(depth === 0 && entry.name === ".last-run.json"))
                            deniedTableEvidence++;
                    }
                };
                walk(outputDir, 0);
            }
            catch {
                deniedTableEvidence++;
            }
        }
        if (deniedTableEvidence) {
            abortMessage ??= "正式表格运行发现未获批准的附件、输出或临时文件";
            fail("正式表格运行发现未获批准的附件、输出或临时文件", "evidence");
        }
        if (deniedWebEvidence) {
            const message = '正式 Web 发现未获批准的附件、输出或临时文件';
            abortMessage ??= message;
            fail(message, 'evidence');
            store.writeNew('web-evidence-policy-issues.txt', 'unapproved-evidence: ' + deniedWebEvidence + '\n');
        }
        const converted = convertRun({
            runId,
            ...(projectId ? { project: projectId } : {}),
            items: plan.items.map((i) => ({ testCase: pinned(chosenCases.find((d) => d.document.id === i.caseId)), tests: i.tests })),
            results,
            completed: abortMessage === undefined,
            ...(abortMessage ? { abortMessage } : {}),
            executedBy: program,
            secrets: secretValues(o),
            newId: (kind) => createAssetId(kind),
            now: () => new Date().toISOString(),
        });
        if (apiReview && !converted.evidence.some((e) => e.description?.startsWith('Playwright 附件 reviewed-api-observations（'))) {
            abortMessage ??= '缺少 API 结构化观测证据';
            fail('缺少 API 结构化观测证据', 'evidence');
        }
        for (const exe of converted.executions) {
            store.writeNew(`executions/${exe.id}.json`, `${JSON.stringify(exe, null, 2)}\n`);
            report.counts[exe.status] += 1;
        }
        const evidenceFailures = [];
        const observations = [];
        const webEvidence = [];
        const tableEvidence = [];
        for (const planEv of converted.evidence) {
            const view = web?.binding.configurations.find(v => v.id === converted.executions.find(e => e.id === planEv.execution?.id)?.configuration);
            const failed = converted.executions.some(e => e.id === planEv.execution?.id && e.status === 'Failed');
            const tableExe = reviewedTable ? converted.executions.find(e => e.id === planEv.execution?.id) : undefined;
            const tableView = manifest.configurations.find(c => c.id === tableExe?.configuration)?.viewport;
            const accept = reviewedTable ? (raw) => {
                if (!tableExe || !tableView)
                    return false;
                const cfg = { id: tableExe.configuration, width: tableView.width, height: tableView.height, touch: tableExe.configuration === "mobile" };
                return planEv.description === TABLE_OBSERVATION
                    ? isTableObservation(raw, cfg, tableExe.status === "Passed")
                    : planEv.description === TABLE_FAILURE && tableExe.status === "Failed" && isWebFailurePng(raw, cfg);
            } : web ? (raw) => !!view && (planEv.description === WEB_OBSERVATION_DESCRIPTION
                ? isWebObservation(raw, view, web.binding.review.planDigest, web.binding.review.operations.map(op => op.op), failed)
                : planEv.description === WEB_FAILURE_DESCRIPTION && failed && isWebFailurePng(raw, view)) : undefined;
            const stored = store.storeEvidence(planEv, outputDir, accept);
            if ('digest' in stored) {
                store.writeNew(`evidence/${stored.id}.json`, `${JSON.stringify(stored, null, 2)}\n`);
                if (declarative && stored.description === OBSERVATION)
                    observations.push(stored);
                if (web)
                    webEvidence.push(stored);
                if (reviewedTable)
                    tableEvidence.push(stored);
            }
            else {
                fail(`证据 ${stored.evidenceId}：${stored.message}`, 'evidence');
                evidenceFailures.push(`${stored.evidenceId}：${stored.message}`);
                abortMessage ??= `证据采集不完整：${stored.evidenceId}，${stored.message}`;
            }
        }
        if (evidenceFailures.length)
            store.writeNew('evidence-issues.txt', evidenceFailures.join('\n') + '\n');
        if (web) {
            try {
                const rows = converted.executions.map(exe => ({ configuration: exe.configuration, executionId: exe.id, attempt: exe.attempts[0]?.number ?? 0, status: exe.status }));
                const checks = checkWebViewportEvidence(runId, web.binding.configurations.map(x => x.id), rows, webEvidence);
                if (checks.claims.some(c => c.observation === 'missing' || c.failureScreenshot === 'missing'))
                    throw new Error();
                for (const row of rows) {
                    const ev = webEvidence.find(e => e.execution?.id === row.executionId && e.description === 'Playwright 附件 declarative-web-observations（已按规则脱敏）');
                    if (!ev)
                        throw new Error();
                    const bytes = loadReviewFile(join(store.dir, ev.location.path), 65536);
                    if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== ev.digest)
                        throw new Error();
                    const receipt = JSON.parse(bytes.toString('utf8'));
                    const cfg = web.binding.configurations.find(v => v.id === row.configuration);
                    if (!receipt || !cfg || receipt.version !== 1 || receipt.planSHA256 !== web.binding.review.planDigest ||
                        receipt.configuration !== cfg.id || receipt.viewport?.width !== cfg.width || receipt.viewport?.height !== cfg.height ||
                        !['passed', 'failed'].includes(receipt.outcome ?? '') || receipt.error ||
                        row.status !== (receipt.outcome === 'passed' ? 'Passed' : 'Failed') ||
                        (receipt.outcome === 'failed' && receipt.evidenceCaptured !== true) || receipt.steps?.length !== web.binding.review.operations.length)
                        throw new Error();
                    let failed = false;
                    if (!receipt.steps.every((step, i) => {
                        const expected = web.binding.review.operations[i];
                        if (step.index !== i + 1 || step.op !== expected?.op)
                            return false;
                        if (failed)
                            return step.status === 'not-run';
                        if (step.status === 'failed') {
                            failed = true;
                            return true;
                        }
                        return step.status === 'passed';
                    }) || failed !== (receipt.outcome === 'failed'))
                        throw new Error();
                }
            }
            catch {
                abortMessage ??= '逐视口观测、执行结果或失败截图不一致';
                fail('逐视口观测、执行结果或失败截图不一致', 'evidence');
            }
        }
        let observationDigest;
        if (declarative) {
            try {
                const ev = observations[0];
                if (observations.length !== 1 || !ev || ev.mediaType !== 'application/json')
                    throw new Error();
                const bytes = loadReviewFile(join(store.dir, ev.location.path), 65536);
                if ('sha256:' + createHash('sha256').update(bytes).digest('hex') !== ev.digest)
                    throw new Error();
                const receipt = JSON.parse(bytes.toString('utf8'));
                if (!receipt || receipt.version !== 1 || 'sha256:' + String(receipt.planSHA256) !== declarative.planDigest ||
                    !['passed', 'failed', 'error'].includes(String(receipt.outcome)))
                    throw new Error();
                const left = converted.executions[0];
                if (converted.executions.length !== 1 || !left || (receipt.outcome === 'passed') !== (left.status === 'Passed'))
                    throw new Error();
                observationDigest = ev.digest;
            }
            catch {
                abortMessage ??= '缺少与本次计划、执行结果一致的唯一声明式 API 观测证据';
                fail('缺少与本次计划、执行结果一致的唯一声明式 API 观测证据', 'evidence');
            }
        }
        const measuredBrowsers = new Map();
        if (reviewedTable) {
            try {
                for (const e of converted.executions) {
                    const owned = tableEvidence.filter(x => x.execution?.id === e.id && x.attempt === 1);
                    const observation = owned.find(x => x.description === TABLE_OBSERVATION);
                    if (!observation || owned.length !== (e.status === "Failed" ? 2 : 1))
                        throw Error();
                    if (e.status === "Failed" && !owned.some(x => x.description === TABLE_FAILURE))
                        throw Error();
                    const bytes = loadReviewFile(join(store.dir, observation.location.path), 4096);
                    if (digestTableBytes(bytes) !== observation.digest)
                        throw Error();
                    const cfg = manifest.configurations.find(c => c.id === e.configuration)?.viewport;
                    if (!cfg || !isTableObservation(bytes, { id: e.configuration, ...cfg, touch: e.configuration === "mobile" }, e.status === "Passed"))
                        throw Error();
                    const browser = JSON.parse(bytes.toString("utf8"));
                    measuredBrowsers.set(e.configuration, browser.browserVersion);
                }
            }
            catch {
                abortMessage ??= "缺少同一表格用例的逐视口已核验观测或失败截图";
                fail("缺少同一表格用例的逐视口已核验观测或失败截图", "evidence");
            }
        }
        // 11. 运行清单的最终状态
        const finished = {
            ...manifest,
            ...(reviewedTable ? { configurations: nonEmpty(manifest.configurations.map(cfg => {
                    const version = measuredBrowsers.get(cfg.id);
                    return version ? { ...cfg, browser: { name: "chrome", version },
                        ...(cfg.id === "mobile" ? { device: { name: "mobile", category: "mobile", emulated: true } } : {}) } : cfg;
                })) } : {}),
            ...(declarative && observationDigest ? { execution: { ...manifest.execution,
                    declarativeApi: { planDigest: declarative.planDigest, observationDigest } } } : {}),
            state: abortMessage ? 'aborted' : 'completed',
            finishedAt: new Date().toISOString(),
            ...(abortMessage ? { abortReason: { category: outcome.timedOut ? 'timeout' : outcome.cancelled ? 'cancelled' : 'engine-error', message: abortMessage } } : {}),
        };
        store.replace(manifestPath, `${JSON.stringify(finished, null, 2)}\n`);
        report.run = { ...report.run, state: finished.state };
    }
    finally {
        store.remove('.work');
    }
    // 12. 生成的记录必须通过完整校验：运行目录自带快照，可以单独作为一个资产集合校验
    const check = indexAssets(scanAssetPath(store.dir)).report;
    for (const i of check.issues.filter((x) => x.severity !== 'info')) {
        report.issues.push({ stage: 'validation', severity: i.severity === 'error' ? 'error' : 'warning', message: `${i.file} [${i.code}] ${i.message}` });
    }
}
/** 前置检查已保证非空（没有可执行的用例或项目时会报错），这里再断言一次，避免写出不合法的运行清单。 */
function nonEmpty(list) {
    const [first, ...rest] = list;
    if (first === undefined)
        throw new Error('内部错误：计划或配置为空');
    return [first, ...rest];
}
function secretValues(o) {
    return o.secretEnv.map((name) => process.env[name] ?? '').filter((v) => v.length >= 4);
}
