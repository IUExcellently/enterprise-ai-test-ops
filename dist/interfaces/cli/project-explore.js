import { inspectSyntheticBrowserCapability } from '../../adapters/playwright/synthetic-browser-capability.js';
import { prepareStageEApproval, verifyStageEApproval } from '../../core/project-scope-review/stage-e-approval.js';
import { prepareAssertionSemantics, verifyAssertionSemantics } from '../../core/project-explorer/assertion-semantics.js';
import { observeAndSaveSyntheticLoopback } from './project-explore-loopback.js';
import { mergeBusinessExpectations } from '../../core/project-explorer/expectation-merge.js';
import { inspectDeclarativePreflight } from '../../core/project-scope-review/declarative-preflight.js';
import { prepareTargetObservationApproval, verifyTargetObservationApproval } from '../../core/project-explorer/target-observation-approval.js';
import { runSyntheticDynamicLab } from '../../adapters/playwright/synthetic-dynamic.js';
import { bindBusinessExpectation, prepareBusinessExpectation, prepareExpectationReview, verifyExpectationHistory } from '../../core/project-explorer/business-expectations.js';
import { isSyntheticFormId, runSyntheticFormLab } from '../../adapters/playwright/synthetic-form-explorer.js';
import { startExplorerLabBroker } from '../mcp/explorer-lab-broker.js';
import { readExplorerLabManifest } from '../mcp/explorer-lab-client.js';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { basename } from 'node:path';
import { indexExplorerProject, diffExplorerIndexes } from '../../adapters/project-explorer/index.js';
import { readExplorerArtifact, saveExplorerArtifact, writeExplorerExport } from '../../adapters/project-explorer/storage.js';
import { explorerInputKinds, routeExplorerIntent } from '../../core/project-explorer/intent.js';
import { appendBlackboxObservation, buildBlackboxGraph, resumeBlackboxGraph } from '../../core/project-blackbox-graph/index.js';
import { inspectChromeMcpBridge } from '../../core/chrome-exploration/bridge-admission.js';
import { prepareObservedInteractionDrafts } from '../../core/project-explorer/observed-interaction-drafts.js';
import { prepareTargetReview } from '../../core/project-explorer/target-review.js';
import { prepareTargetPreview } from '../../core/project-explorer/target-preview.js';
import { prepareObservationDrafts } from '../../core/project-explorer/observation-drafts.js';
import { prepareObservedBusinessMap } from '../../core/project-explorer/observed-business-map.js';
import { inspectScopeHandoffBytes } from '../../core/project-scope-review/bytes.js';
import { prepareExplorerCases } from '../../core/project-explorer/index.js';
import { preparePageExploration, validatePageGraph } from '../../core/project-page-exploration/index.js';
import { bindProjectScopeHandoff, prepareProjectScope } from '../../core/project-scope-review/index.js';
import { explicitScopePublicTrust, prepareDetachedScopeReview, verifyDetachedScopeReview } from '../../core/project-scope-review/detached.js';
import { prepareDefensiveReview } from '../../core/defensive-review/index.js';
import { parseAssetBytes } from '../../core/assets/index.js';
import { digestTableBytes } from '../../core/table-intake/review.js';
import { csvCell } from '../../core/table-results/index.js';
import { writeResultWorkbook } from '../../core/table-results/xlsx.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
const help = [
    '用法：testops project-explore <操作> [参数]',
    '  route <任务描述> [--inputs <逗号分隔材料类型>]    离线判断探索模式',
    '  state-import <观察JSON> [--save]                 生成有限状态图；来源未验真',
    '  state-append <成果摘要> <新观察JSON> [--save]     追加已取得的观察，不回放浏览器',
    '  state-resume <成果摘要>                         读取检查点；不继承授权或回放',
    '  interaction-drafts <状态图摘要> <归类JSON> [--save]   从已记录的具体动作与前后状态生成待审设计',
    '  target-observation-signing <目标审核JSON> <签署材料JSON>     生成只读观察签署字节；不联网',
    '  target-observation-check <目标审核JSON> <回执材料JSON> --reviewer <ID> --public-key <PEM>   离线核签；传输关闭',
    '  target-review <目标审核材料JSON>                  绑定会话、角色、时效和预算；不授予访问',
    '  target-preview <目标配置JSON>                    离线规范化目标，尚不能执行',
    '  observation-drafts <状态图摘要> <归类JSON> [--save]   根据具体观察控件生成待审用例',
    '  business-map <状态图摘要> <归类JSON> [--save]    校验业务地图的观察锚点',
    '  chrome-bridge-preflight <锁定JSON> <能力清单JSON> --mcp-proposal <JSON> --archive <本地包>   MCP 离线预审',
    '  scope-check-files <范围摘要> <回执JSON> --reviewer <ID> --public-key <PEM> --plan <清单JSON> --plan-file <文件> --script-file <文件>   重算实际字节摘要',
    '  expectation-prepare <状态图摘要> <材料JSON> [--packet <草案摘要> --step <步骤ID>] [--save]  绑定观察及原始推断，生成待审预期',
    '  expectation-signing <预期摘要> <材料JSON>          生成独立审签字节，不签名',
    '  expectation-merge <草案摘要> <合并JSON> --expectations-digest <独立摘要> --reviewer <ID> --public-key <PEM> [--save]   多步复验与非执行草案合并',
    '  assertion-semantics-signing <草案摘要> <语义签署JSON>   --expectations <合并JSON> --expectations-digest <摘要> --expectation-reviewer <ID> --expectation-key <PEM> --plan-file <文件>',
    '  assertion-semantics-check <草案摘要> <语义回执JSON>   同签署选项，另需 --reviewer <ID> --public-key <PEM>',
    '  stage-e-signing|stage-e-check <范围摘要> <D回执JSON>   另需语义回执、独立 E 公钥及计划材料；不运行',
    '  stage-e-preflight <范围摘要> <D回执JSON> --reviewer <ID> --public-key <PEM> --expectations <合并JSON> --expectations-digest <独立摘要> --expectation-reviewer <ID> --expectation-key <PEM> --plan-file <文件> --plan-digest <摘要>   离线语义预检',
    '  expectation-bind <预期摘要> <历史JSON> --packet <草案摘要> --head <摘要> --reviewer <ID> --public-key <PEM> [--save]   核验并投影单步骤草案',
    '  expectation-check <预期摘要> <历史JSON> --reviewer <ID> --public-key <PEM> [--head <摘要>]   独立验签，无执行授权',
    '  loopback-lab --synthetic-only [--save]         一次固定合成 HTTP 取件和独立浏览器观察',
    '  dynamic-lab <workshop|dispatch> --synthetic-only   真实 Chrome 验证合成表单事件',
    '  form-lab <delivery-method|training-format> --synthetic-only [--save]  合成原生选择、联动和校验观测',
    '  browser-lab-start --synthetic-only            前台启动一次性本地浏览器实验服务',
    '  owned-resource-lab --synthetic-only          中介取件四个自有固定回环资源；不启动浏览器',
    '  synthetic-page-diagnosis --synthetic-only   固定 Chrome 阶段诊断；默认不启动',
    '  owned-browser-handoff --synthetic-only      固定浏览器／中介交接探针；禁止弱隔离回退',
    '  owned-file-policy --synthetic-only           只核验两个自建文件的系统策略，不启动浏览器',
    '  owned-http-lab --synthetic-only              本机自有回环隔离实测；不接受目标地址',
    '  browser-capability                           只读探测本机合成浏览器组件；不联网、不运行',
    '  browser-lab-status <会话清单>                  检查清单有效期，不连接或使用会话',
    '  unified-lab-config                            输出固定合成统一探索的 MCP 配置；不启动进程',
    '  qoder-lab-config [--lab-session <会话清单>]      输出合成实验的 MCP 配置；不启动进程',
    '  index [目录] [--save]                        只读有界源码索引；可显式保存',
    '  delta <索引摘要> [--project <目录>]            对照现在和保存的源码索引',
    '  blackbox-plan <URL> [--project <目录>] [--save] 页面入口待审核；不打开浏览器',
    '  page-import <计划JSON> <页面地图JSON> [--save]  核对有界观察结构；不是执行证据',
    '  api-plan <URL> [--openapi <JSON>] [--save]     仅分析显式契约；不调用接口',
    '  prepare <宿主草案JSON> [--basis <摘要>] [--defensive <JSON>] [--save]   校验业务地图和用例草案',
    '  scope <草案摘要> <选择JSON> [--save]            生成待签范围；不授予授权',
    '  scope-signing <范围摘要> <审签元数据JSON>        给独立审签者准备文本和边界字节',
    '  scope-check <范围摘要> <回执JSON> --reviewer <ID> --public-key <PEM>   按显式公钥验签',
    '  scope-handoff <范围摘要> <回执JSON> --reviewer <ID> --public-key <PEM> --plan <待审清单JSON>   仅校验交接边界',
    '  show <成果摘要> [--project <目录>]               复核并读回保存的成果',
    '  export <草案摘要> --format json|outline|csv|xlsx|md --out <新文件名>   单独导出待审用例',
    '除 index 可直接指定目录外，均可用 --project 指定本地成果归属。不授权真实目标、不联网、不运行正式业务测试。',
].join('\n') + '\n';
const fail = (s = 'project-explore-invalid-input') => { throw Error(s); };
const record = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const list = (v) => Array.isArray(v) ? v : fail();
const str = (v) => typeof v === 'string' ? v : fail();
const bytesToJson = (bytes) => {
    const r = parseAssetBytes(bytes, 'project-explore.json', 'json');
    return r.ok ? r.value : fail();
};
function stored(project, id, kind) {
    const a = readExplorerArtifact(project, id);
    if (kind && a.kind !== kind)
        return fail();
    return a;
}
function recomputeMerge(project, packet, manifest, expectedDigest, reviewerId, keyFile, now) {
    const bytes = loadReviewFile(manifest, 512 * 1024);
    if (digestTableBytes(bytes) !== expectedDigest)
        return fail('expectation-manifest-digest-mismatch');
    const raw = asRecord(bytesToJson(bytes));
    if (Object.keys(raw).sort().join(',') !== 'items,version' || raw.version !== 1 ||
        !Array.isArray(raw.items) || !raw.items.length || raw.items.length > 64)
        return fail();
    const trust = { reviewerId, publicKeyPem: loadReviewFile(keyFile, 1024).toString('utf8') };
    const input = raw.items.map((entry) => {
        const m = asRecord(entry);
        if (Object.keys(m).sort().join(',') !== 'expectationArtifactId,head,history')
            return fail();
        return { asset: stored(project, str(m.expectationArtifactId), 'business-expectation').data, head: str(m.head), history: m.history, trust };
    });
    return mergeBusinessExpectations(packet, input, now);
}
function asRecord(v) { return record(v) ? v : fail(); }
function entryTarget(raw) {
    // 裸域名只规范化为待审 HTTPS URL；不解析 DNS 或连接。
    return /^(?:[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\.)+[a-zA-Z]{2,63}$/u.test(raw) && raw.length <= 253 ?
        'https://' + raw.toLowerCase() + '/' : raw;
}
function commandApi(origin, openapi) {
    // 服务地址只是研究输入；不探测地址、不猜测 OpenAPI 位置、不访问服务器。
    const u = new URL(entryTarget(origin));
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.hash || u.search ||
        /[%\\]/u.test(u.pathname) || origin.length > 512)
        return fail();
    const target = u.origin + u.pathname;
    if (!openapi)
        return { target, operations: [], unknown: ['未提供 OpenAPI；不能确定接口或业务预期'], authorization: 'not-granted' };
    const bytes = loadReviewFile(openapi, 1024 * 1024), d = asRecord(bytesToJson(bytes));
    if (typeof d.openapi !== 'string' || !/^3\.[01]\.\d+$/u.test(d.openapi))
        return fail();
    const paths = Object.entries(asRecord(d.paths));
    if (paths.length > 512)
        return fail();
    let omittedPaths = 0, omittedOperations = 0;
    const operations = paths.flatMap(([path, value]) => {
        if (!/^\/(?:[A-Za-z0-9_-]+|\{[A-Za-z0-9_-]+\})?(?:\/(?:[A-Za-z0-9_-]+|\{[A-Za-z0-9_-]+\}))*$/u.test(path) ||
            path.length > 192 || !record(value)) {
            omittedPaths++;
            return [];
        }
        return Object.entries(value).flatMap(([m, v]) => {
            if (['get', 'head', 'options', 'post', 'patch', 'put', 'delete'].includes(m) && record(v))
                return [{ method: m.toUpperCase(), path, qualification: 'contract-only', authorized: false }];
            omittedOperations++;
            return [];
        });
    });
    return { target, contractDigest: digestTableBytes(bytes), operations, omittedPaths, omittedOperations, unknown: ['未观察服务行为', '依赖、认证和写入效果均未核验'],
        authorization: 'not-granted' };
}
function defaultDefensivePlan(draft, basis) {
    // 只声明已看到的资料类型，不反推控制是否有效、缺失或可利用。未知项也纳入人工待审清单。
    const candidates = new Set();
    if (draft.packet.cases.some(c => c.testType === 'ui' || c.testType === 'e2e') || basis?.kind === 'page-graph' || basis?.kind === 'state-graph')
        candidates.add('browser-output');
    if (draft.packet.cases.some(c => c.roleIds.length > 0))
        candidates.add('roles');
    if (draft.packet.cases.some(c => c.hasSideEffects === true))
        candidates.add('mutation');
    if (basis?.kind === 'index' && basis.data.facts.some(f => f.kind === 'manager' || f.kind === 'package'))
        candidates.add('dependencies');
    const most = JSON.stringify({ version: 1, sourceDigest: draft.digest, inventoryDigest: basis?.id ?? draft.digest,
        surfaces: [...candidates].sort().map(surface => ({ surface, present: true })), facts: [] });
    return prepareDefensiveReview(most);
}
function packetRecord(data) {
    const typed = asRecord(data);
    return asRecord(typed.packet);
}
function packetCases(data) {
    const p = packetRecord(data);
    return list(p.cases).map(asRecord);
}
function exportPacket(data, format) {
    if (format === 'json' || format === 'outline')
        return Buffer.from(JSON.stringify(format === 'json' ? data : asRecord(asRecord(data).outline), null, 2) + '\n');
    const rows = [['用例 ID', '草案资产', '业务模块/功能', '标题', '类别', '优先级', '操作与逐项预期', '状态']];
    for (const c of packetCases(data)) {
        const rawSteps = list(c.steps).map(asRecord);
        rows.push([str(c.id), typeof c.assetId === 'string' ? c.assetId : '', typeof c.featureId === 'string' ? c.featureId : '',
            str(c.title), typeof c.category === 'string' ? c.category : '', typeof c.priority === 'string' ? c.priority : '',
            rawSteps.map(x => [x.action, x.expected ?? x.claimId].filter(v => typeof v === 'string').join('：')).join('\n'), '待审核']);
    }
    if (format === 'xlsx')
        return writeResultWorkbook(rows);
    if (format === 'csv')
        return Buffer.from('\uFEFF' + rows.map(r => r.map(csvCell).join(',')).join('\r\n') + '\r\n');
    if (format === 'md')
        return Buffer.from('# 项目用例草案\n\n待审核，非执行许可。\n\n' + rows.slice(1).map(row => row.map(col => String(col).replace(/[<>&`|]/gu, ch => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '`': '&#96;', '|': '&#124;' }[ch] ?? ch)).replace(/\s+/gu, ' ')).join(' · ')).join('\n') + '\n');
    return fail();
}
/** 离线业务资料与显式固定合成实验分离；不调用模型或执行真实目标。 */
export async function runProjectExplore(argv, io, signal) {
    let parsed;
    try {
        parsed = parseArgs({ args: [...argv], allowPositionals: true, options: {
                'synthetic-only': { type: 'boolean' }, 'lab-session': { type: 'string' },
                help: { type: 'boolean', short: 'h' }, json: { type: 'boolean' }, project: { type: 'string' }, save: { type: 'boolean' },
                'plan-file': { type: 'string' }, 'plan-digest': { type: 'string' }, expectations: { type: 'string' }, 'expectations-digest': { type: 'string' },
                'expectation-reviewer': { type: 'string' }, 'expectation-key': { type: 'string' },
                semantics: { type: 'string' }, 'semantic-reviewer': { type: 'string' }, 'semantic-key': { type: 'string' },
                'e-review': { type: 'string' }, 'e-reviewer': { type: 'string' }, 'e-key': { type: 'string' }, 'script-file': { type: 'string' }, 'mcp-proposal': { type: 'string' }, archive: { type: 'string' },
                inputs: { type: 'string' }, head: { type: 'string' }, packet: { type: 'string' }, step: { type: 'string' }, reviewer: { type: 'string' }, 'public-key': { type: 'string' }, plan: { type: 'string' }, basis: { type: 'string' }, defensive: { type: 'string' }, openapi: { type: 'string' }, format: { type: 'string' }, out: { type: 'string' },
            } });
    }
    catch {
        io.stderr(help);
        return ExitCode.Usage;
    }
    const [op, one, two, ...extra] = parsed.positionals, { project = '.', save, basis, defensive, openapi, format, out } = parsed.values;
    if (parsed.values.help) {
        io.stdout(help);
        return ExitCode.Success;
    }
    if (extra.length || !op) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    const semanticOptions = ['project', 'expectations', 'expectations-digest', 'expectation-reviewer', 'expectation-key', 'plan-file'];
    const preflightOptions = [...semanticOptions, 'reviewer', 'public-key', 'plan-digest'];
    const stageEOptions = [...preflightOptions, 'semantics', 'semantic-reviewer', 'semantic-key', 'e-review', 'e-reviewer', 'e-key'];
    const optionSets = { 'browser-capability': [], 'owned-http-lab': ['synthetic-only'], 'owned-resource-lab': ['synthetic-only'], 'owned-browser-handoff': ['synthetic-only'], 'synthetic-page-diagnosis': ['synthetic-only'], 'owned-file-policy': ['synthetic-only'], 'form-lab': ['synthetic-only', 'project', 'save'], 'browser-lab-start': ['synthetic-only'], 'browser-lab-status': [], 'qoder-lab-config': ['lab-session'], 'unified-lab-config': [], route: ['inputs'], 'state-import': ['project', 'save'], 'state-resume': ['project'], 'state-append': ['project', 'save'], 'business-map': ['project', 'save'], 'observation-drafts': ['project', 'save'], 'interaction-drafts': ['project', 'save'], 'target-preview': [], 'target-review': [], 'target-observation-signing': [], 'target-observation-check': ['reviewer', 'public-key'],
        'loopback-lab': ['synthetic-only', 'save', 'project'], 'dynamic-lab': ['synthetic-only'], 'expectation-prepare': ['project', 'save', 'packet', 'step'], 'expectation-bind': ['project', 'save', 'packet', 'head', 'reviewer', 'public-key'],
        'expectation-merge': ['project', 'save', 'reviewer', 'public-key', 'expectations-digest'],
        'assertion-semantics-signing': semanticOptions, 'assertion-semantics-check': [...semanticOptions, 'reviewer', 'public-key'],
        'stage-e-preflight': preflightOptions, 'stage-e-signing': stageEOptions, 'stage-e-check': stageEOptions, 'expectation-signing': ['project'], 'expectation-check': ['project', 'reviewer', 'public-key', 'head'],
        'chrome-bridge-preflight': ['mcp-proposal', 'archive'], 'scope-check-files': ['project', 'reviewer', 'public-key', 'plan', 'plan-file', 'script-file'], index: ['project', 'save'], delta: ['project'], prepare: ['project', 'save', 'basis', 'defensive'],
        'blackbox-plan': ['project', 'save'], 'page-import': ['project', 'save'], 'api-plan': ['project', 'save', 'openapi'], scope: ['project', 'save'], 'scope-signing': ['project'], 'scope-check': ['project', 'reviewer', 'public-key'],
        'scope-handoff': ['project', 'reviewer', 'public-key', 'plan'], show: ['project'],
        export: ['project', 'format', 'out'] };
    const allowed = optionSets[op];
    if (!allowed || Object.keys(parsed.values).some(x => x !== 'json' && !allowed.includes(x))) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    const emit = (data) => io.stdout(JSON.stringify({ authorization: 'not-granted', executed: false, ...data }, null, parsed.values.json ? 0 : 2) + '\n');
    const output = (kind, data, projectDir = project) => {
        emit({ kind, data, ...(save ? { artifactId: saveExplorerArtifact(projectDir, kind, data) } : {}) });
    };
    try {
        if (op === 'owned-resource-lab' && parsed.positionals.length === 1 && parsed.values['synthetic-only'] === true) {
            const { probeOwnedResourceTransport } = await import('../../adapters/playwright/owned-resource-transport.js');
            const data = await probeOwnedResourceTransport();
            emit({ kind: op, engineeringProbe: true, formalBusinessExecution: false, data });
            if (data.status !== 'verified')
                return ExitCode.Failure;
        }
        else if (op === 'synthetic-page-diagnosis' && !one && !two && parsed.values['synthetic-only'] === true) {
            const { probeSyntheticPageDiagnosis } = await import('../../adapters/playwright/synthetic-page-diagnosis.js');
            const data = await probeSyntheticPageDiagnosis();
            emit({ kind: op, engineeringProbe: true, formalBusinessExecution: false, data });
        }
        else if (op === 'owned-browser-handoff' && !one && !two && parsed.values['synthetic-only'] === true) {
            const { probeOwnedBrowserResourceHandoff } = await import('../../adapters/playwright/owned-browser-resource-handoff.js');
            const data = await probeOwnedBrowserResourceHandoff();
            emit({ kind: op, engineeringProbe: true, formalBusinessExecution: false, data });
            if (!('outcome' in data) || data.outcome.status !== 'observed')
                return ExitCode.Failure;
        }
        else if (op === 'owned-file-policy' && !one && !two && parsed.values['synthetic-only'] === true) {
            const { probeIsolatedRuntimeCapabilities } = await import('../../adapters/playwright/isolated-runtime-capabilities.js');
            const data = await probeIsolatedRuntimeCapabilities();
            emit({ kind: op, engineeringProbe: true, formalBusinessExecution: false, data });
            if (data.status !== 'verified-owned-file-policy')
                return ExitCode.Failure;
        }
        else if (op === 'owned-http-lab' && !one && !two && parsed.values['synthetic-only'] === true) {
            const { probeOwnedHttpBoundary } = await import('../../adapters/playwright/owned-http-boundary.js');
            const { probeOwnedChromeHttpBoundary } = await import('../../adapters/playwright/owned-chrome-http-boundary.js');
            const node = await probeOwnedHttpBoundary(), chrome = await probeOwnedChromeHttpBoundary();
            emit({ kind: op, engineeringProbe: true, formalBusinessExecution: false, data: { node, chrome, productionHttp: 'blocked' } });
        }
        else if (op === 'browser-capability' && !one && !two) {
            emit({ kind: op, data: await inspectSyntheticBrowserCapability() });
        }
        else if (op === 'loopback-lab' && !one && !two && parsed.values['synthetic-only'] === true) {
            const { sample, graph, artifactId } = await observeAndSaveSyntheticLoopback(project, save === true, signal);
            emit({ kind: op, data: { ...sample, graph }, ...(artifactId ? { artifactId } : {}) });
        }
        else if (op === 'dynamic-lab' && one && !two && !save && parsed.values['synthetic-only'] === true && (one === 'workshop' || one === 'dispatch')) {
            const result = await runSyntheticDynamicLab(one, signal);
            emit({ kind: op, data: result });
            if (result.stop !== 'complete')
                return ExitCode.Failure;
        }
        else if (op === 'expectation-prepare' && one && two) {
            const prior = asRecord(stored(project, one, 'state-graph').data);
            const graph = resumeBlackboxGraph(prior.checkpoint, str(prior.digest));
            const m = asRecord(bytesToJson(loadReviewFile(two, 64 * 1024)));
            if (Object.keys(m).sort().join(',') !== 'grouping,input')
                return fail();
            const { packet, step } = parsed.values;
            if ((packet === undefined) !== (step === undefined) || packet === '' || step === '')
                return fail();
            output('business-expectation', prepareBusinessExpectation(graph.checkpoint, one, m.grouping, m.input, packet && step ? { packet: stored(project, packet, 'packet'), stepId: step } : undefined));
        }
        else if (op === 'expectation-signing' && one && two && !save) {
            const asset = stored(project, one, 'business-expectation').data;
            const m = asRecord(bytesToJson(loadReviewFile(two, 256 * 1024)));
            const { history, decision, reviewerId, issuedAtMs, expiresAtMs, nonce } = m;
            if (Object.keys(m).sort().join(',') !== 'decision,expiresAtMs,history,issuedAtMs,nonce,reviewerId' ||
                typeof issuedAtMs !== 'number' || typeof expiresAtMs !== 'number')
                return fail();
            emit({ kind: op, productionTrustEstablished: false, data: prepareExpectationReview(asset, history, decision, str(reviewerId), issuedAtMs, expiresAtMs, str(nonce)) });
        }
        else if (op === 'expectation-merge' && one && two && parsed.values.reviewer && parsed.values['public-key']) {
            const packet = stored(project, one, 'packet');
            output('merged-assertion-draft', recomputeMerge(project, packet, two, str(parsed.values['expectations-digest']), parsed.values.reviewer, parsed.values['public-key'], Date.now()));
        }
        else if ((op === 'assertion-semantics-signing' || op === 'assertion-semantics-check') && one && two) {
            const p = parsed.values, now = Date.now(), packet = stored(project, one, 'packet');
            const merge = recomputeMerge(project, packet, str(p.expectations), str(p['expectations-digest']), str(p['expectation-reviewer']), str(p['expectation-key']), now);
            const bytes = loadReviewFile(str(p['plan-file']), 64 * 1024);
            const m = asRecord(bytesToJson(loadReviewFile(two, 128 * 1024)));
            if (op === 'assertion-semantics-signing') {
                if (Object.keys(m).sort().join(',') !== 'expiresAtMs,issuedAtMs,mapping,nonce,reviewerId' ||
                    typeof m.issuedAtMs !== 'number' || typeof m.expiresAtMs !== 'number')
                    return fail();
                emit({ kind: op, data: prepareAssertionSemantics(merge, bytes, m.mapping, str(m.reviewerId), m.issuedAtMs, m.expiresAtMs, str(m.nonce)) });
            }
            else {
                if (Object.keys(m).sort().join(',') !== 'mapping,receipt')
                    return fail();
                const trust = { reviewerId: str(p.reviewer), publicKeyPem: loadReviewFile(str(p['public-key']), 1024).toString('utf8') };
                emit({ kind: op, trust: 'operator-supplied-key', productionTrustEstablished: false,
                    data: verifyAssertionSemantics(merge, bytes, m.mapping, m.receipt, trust, now) });
            }
        }
        else if ((op === 'stage-e-preflight' || op === 'stage-e-signing' || op === 'stage-e-check') && one && two) {
            const scope = stored(project, one, 'scope').data;
            const p = parsed.values;
            const now = Date.now();
            const trust = explicitScopePublicTrust({ reviewerId: str(p.reviewer), publicKeyPem: loadReviewFile(str(p['public-key']), 1024).toString('utf8') });
            const packet = stored(project, scope.packetDigest, 'packet');
            // 只能现场重验原始签名；磁盘中保存的合并视图不是信任凭据。
            const merge = recomputeMerge(project, packet, str(p.expectations), str(p['expectations-digest']), str(p['expectation-reviewer']), str(p['expectation-key']), now);
            const planBytes = loadReviewFile(str(p['plan-file']), 64 * 1024);
            const preflight = inspectDeclarativePreflight(scope, loadReviewFile(two, 4096), trust, planBytes, str(p['plan-digest']), merge, now);
            if (op === 'stage-e-preflight') {
                emit({ kind: op, trust: 'operator-supplied-keys', productionTrustEstablished: false, data: preflight });
            }
            else {
                const material = asRecord(bytesToJson(loadReviewFile(str(p.semantics), 128 * 1024)));
                const e = asRecord(bytesToJson(loadReviewFile(str(p['e-review']), 8192)));
                const expectedKeys = op === 'stage-e-check' ? 'executorDigest,expiresAtMs,issuedAtMs,nonce,signature' : 'executorDigest,expiresAtMs,issuedAtMs,nonce';
                if (Object.keys(material).sort().join(',') !== 'mapping,receipt' || Object.keys(e).sort().join(',') !== expectedKeys ||
                    typeof e.issuedAtMs !== 'number' || typeof e.expiresAtMs !== 'number')
                    return fail();
                const semTrust = { reviewerId: str(p['semantic-reviewer']), publicKeyPem: loadReviewFile(str(p['semantic-key']), 1024).toString('utf8') };
                const eTrust = { reviewerId: str(p['e-reviewer']), publicKeyPem: loadReviewFile(str(p['e-key']), 1024).toString('utf8') };
                // 不以标称不同角色代替真正不同的独立公钥。
                const fingerprints = [trust, explicitScopePublicTrust(semTrust), explicitScopePublicTrust(eTrust)]
                    .map(x => x.key.export({ format: 'der', type: 'spki' }).toString('base64'));
                if (new Set(fingerprints).size !== fingerprints.length)
                    return fail('stage-e-reviewer-keys-not-independent');
                const sem = verifyAssertionSemantics(merge, planBytes, material.mapping, material.receipt, semTrust, now);
                const window = { issuedAtMs: e.issuedAtMs, expiresAtMs: e.expiresAtMs, nonce: str(e.nonce) }, executorDigest = str(e.executorDigest);
                const data = op === 'stage-e-signing' ? prepareStageEApproval(preflight, sem, executorDigest, eTrust, window, now) :
                    verifyStageEApproval(preflight, sem, executorDigest, eTrust, window, str(e.signature), now);
                emit({ kind: op, trust: 'operator-supplied-keys', productionTrustEstablished: false, executorBytesVerified: false, data });
            }
        }
        else if (op === 'expectation-bind' && one && two && parsed.values.packet && parsed.values.head && parsed.values.reviewer && parsed.values['public-key']) {
            const asset = stored(project, one, 'business-expectation').data;
            const packet = stored(project, parsed.values.packet, 'packet');
            const trust = { reviewerId: parsed.values.reviewer, publicKeyPem: loadReviewFile(parsed.values['public-key'], 1024).toString('utf8') };
            output('assertion-draft-view', bindBusinessExpectation(asset, packet, bytesToJson(loadReviewFile(two, 256 * 1024)), trust, Date.now(), parsed.values.head));
        }
        else if (op === 'expectation-check' && one && two && !save && parsed.values.reviewer && parsed.values['public-key']) {
            const asset = stored(project, one, 'business-expectation').data;
            const trust = { reviewerId: parsed.values.reviewer, publicKeyPem: loadReviewFile(parsed.values['public-key'], 1024).toString('utf8') };
            emit({ kind: op, trust: 'operator-supplied-key', productionTrustEstablished: false,
                data: verifyExpectationHistory(asset, bytesToJson(loadReviewFile(two, 256 * 1024)), trust, Date.now(), parsed.values.head) });
        }
        else if (op === 'form-lab' && one && !two && parsed.values['synthetic-only'] === true && isSyntheticFormId(one)) {
            const result = await runSyntheticFormLab(one, signal);
            const artifactId = save && result.graph && result.stop === 'complete' ? saveExplorerArtifact(project, 'state-graph', { ...result.graph, observationTrust: 'synthetic-engineering-only', formal: false }) : undefined;
            emit({ kind: op, data: result, ...(artifactId ? { artifactId } : {}) });
            if (result.stop !== 'complete')
                return ExitCode.Failure;
        }
        else if (op === 'browser-lab-start' && !one && !two && parsed.values['synthetic-only'] === true) {
            signal?.throwIfAborted();
            const broker = await startExplorerLabBroker();
            const close = () => { void broker.close(); };
            signal?.addEventListener('abort', close, { once: true });
            try {
                if (signal?.aborted) {
                    await broker.close();
                    return ExitCode.Failure;
                }
                io.stdout(JSON.stringify({ manifestPath: broker.manifestPath, transport: 'private-unix-socket',
                    mode: 'synthetic-only', formal: false, version: 1 }) + '\n');
                await broker.done;
            }
            finally {
                signal?.removeEventListener('abort', close);
                await broker.close();
            }
        }
        else if (op === 'browser-lab-status' && one && !two) {
            const checked = await readExplorerLabManifest(one);
            emit({ mode: 'synthetic-only', transport: 'private-unix-socket', manifest: 'valid', expiresAtMs: checked.expiresAtMs,
                liveness: 'not-probed', formal: false });
        }
        else if (op === 'unified-lab-config' && !one && !two) {
            const entry = fileURLToPath(new URL('../mcp/explorer-lab.js', import.meta.url));
            io.stdout(JSON.stringify({ mcpServers: { 'testops-explorer-unified': { command: process.execPath, args: [entry, '--synthetic-unified-only'] } } }, null, parsed.values.json ? 0 : 2) + '\n');
        }
        else if (op === 'qoder-lab-config' && !one && !two) {
            // 不打印认证令牌；配置仅包含客户端路径和当前会话清单位置。
            const manifest = parsed.values['lab-session'];
            if (manifest)
                await readExplorerLabManifest(manifest);
            const entry = fileURLToPath(new URL(manifest ? '../mcp/explorer-lab-client.js' : '../mcp/explorer-lab.js', import.meta.url));
            const args = manifest ? [entry, '--manifest', manifest] : [entry, '--synthetic-only'];
            io.stdout(JSON.stringify({ mcpServers: { 'testops-explorer-lab': { command: process.execPath, args } } }, null, parsed.values.json ? 0 : 2) + '\n');
        }
        else if (op === 'route' && one && !two) {
            const raw = parsed.values.inputs?.split(',') ?? [];
            if (raw.some(x => !explorerInputKinds.some(k => k === x)))
                return fail();
            emit({ kind: 'route', data: routeExplorerIntent(one, raw) });
        }
        else if (op === 'state-import' && one && !two) {
            const input = asRecord(bytesToJson(loadReviewFile(one, 256 * 1024)));
            const graph = Object.keys(input).sort().join(',') === 'checkpoint,digest' ?
                resumeBlackboxGraph(input.checkpoint, str(input.digest)) : buildBlackboxGraph(input);
            output('state-graph', { ...graph, observationTrust: 'not-attested', formal: false });
        }
        else if (op === 'state-append' && one && two) {
            const prior = asRecord(stored(project, one, 'state-graph').data);
            const append = asRecord(bytesToJson(loadReviewFile(two, 16 * 1024)));
            if (Object.keys(append).sort().join(',') !== 'action,observation')
                return fail();
            const graph = appendBlackboxObservation(prior.checkpoint, str(prior.digest), append.action, append.observation);
            output('state-graph', { ...graph, previousArtifactId: one, observationTrust: 'not-attested', formal: false });
        }
        else if (op === 'state-resume' && one && !two) {
            const prior = asRecord(stored(project, one, 'state-graph').data);
            const state = resumeBlackboxGraph(prior.checkpoint, str(prior.digest));
            emit({ kind: 'state-resume', artifactId: one, data: state, authorizationInherited: false, observationTrust: 'not-attested', formal: false });
        }
        else if (op === 'target-observation-signing' && one && two) {
            const input = bytesToJson(loadReviewFile(one, 64 * 1024));
            const m = asRecord(bytesToJson(loadReviewFile(two, 8192)));
            if (Object.keys(m).sort().join(',') !== 'expiresAtMs,issuedAtMs,nonce,policy,reviewerId' ||
                typeof m.issuedAtMs !== 'number' || typeof m.expiresAtMs !== 'number')
                return fail();
            emit({ kind: op, data: prepareTargetObservationApproval(input, m.policy, str(m.reviewerId), m.issuedAtMs, m.expiresAtMs, str(m.nonce)) });
        }
        else if (op === 'target-observation-check' && one && two && parsed.values.reviewer && parsed.values['public-key']) {
            const input = bytesToJson(loadReviewFile(one, 64 * 1024));
            const m = asRecord(bytesToJson(loadReviewFile(two, 16384)));
            if (Object.keys(m).sort().join(',') !== 'policy,receipt')
                return fail();
            const trust = { reviewerId: parsed.values.reviewer, publicKeyPem: loadReviewFile(parsed.values['public-key'], 1024).toString('utf8') };
            emit({ kind: op, trust: 'operator-supplied-key', productionTrustEstablished: false,
                data: verifyTargetObservationApproval(input, m.policy, m.receipt, trust, Date.now()) });
        }
        else if (op === 'target-review' && one && !two) {
            emit({ kind: op, data: prepareTargetReview(bytesToJson(loadReviewFile(one, 64 * 1024))) });
        }
        else if (op === 'target-preview' && one && !two) {
            emit({ kind: op, data: prepareTargetPreview(bytesToJson(loadReviewFile(one, 64 * 1024))) });
        }
        else if ((op === 'business-map' || op === 'observation-drafts' || op === 'interaction-drafts') && one && two) {
            const prior = asRecord(stored(project, one, 'state-graph').data);
            const graph = resumeBlackboxGraph(prior.checkpoint, str(prior.digest));
            const grouping = bytesToJson(loadReviewFile(two, 64 * 1024));
            output(op, op === 'business-map' ? prepareObservedBusinessMap(graph.checkpoint, one, grouping) :
                op === 'interaction-drafts' ? prepareObservedInteractionDrafts(graph.checkpoint, one, grouping) :
                    prepareObservationDrafts(graph.checkpoint, one, grouping));
        }
        else if (op === 'chrome-bridge-preflight' && one && two && parsed.values['mcp-proposal'] && parsed.values.archive) {
            const pin = bytesToJson(loadReviewFile(one, 16 * 1024));
            const proposal = bytesToJson(loadReviewFile(parsed.values['mcp-proposal'], 32 * 1024));
            const inspection = inspectChromeMcpBridge(pin, proposal, loadReviewFile(parsed.values.archive, 32 * 1024 * 1024), bytesToJson(loadReviewFile(two, 32 * 1024)));
            emit({ kind: op, data: inspection });
            if (inspection.status === 'blocked')
                return ExitCode.Failure;
        }
        else if (op === 'index' && !two) {
            if (one && parsed.values.project)
                return fail();
            const root = one ?? project;
            output('index', indexExplorerProject(root), root);
        }
        else if (op === 'delta' && one && !two) {
            // JSON 字节已由内容地址和存储边界核验；差异接口仍要求版本与索引字段有效。
            const prev = stored(project, one, 'index').data;
            emit({ kind: 'delta', data: diffExplorerIndexes(prev, indexExplorerProject(project)) });
        }
        else if (op === 'blackbox-plan' && one && !two)
            output('page-plan', preparePageExploration(entryTarget(one)));
        else if (op === 'page-import' && one && two) {
            const plan = bytesToJson(loadReviewFile(one, 32 * 1024));
            const graph = await validatePageGraph(plan, bytesToJson(loadReviewFile(two, 256 * 1024)));
            output('page-graph', { shape: 'validated', observationTrust: 'not-attested', formal: false, graph });
        }
        else if (op === 'api-plan' && one && !two)
            output('api-plan', commandApi(one, openapi));
        else if (op === 'prepare' && one && !two) {
            const previous = basis ? stored(project, basis) : undefined;
            if (previous && !['index', 'page-plan', 'api-plan', 'page-graph', 'state-graph'].includes(previous.kind))
                return fail();
            const draft = prepareExplorerCases(loadReviewFile(one, 1024 * 1024), new Date().toISOString());
            const safeguards = defensive ? prepareDefensiveReview(loadReviewFile(defensive, 16 * 1024).toString('utf8')) : defaultDefensivePlan(draft, previous);
            const files = previous?.kind === 'index' ? new Map(previous.data.files.map(x => [x.path, x.digest])) : new Map();
            const dynamicBasis = previous?.kind === 'state-graph' ? asRecord(previous.data) : undefined;
            const stateIds = new Set(dynamicBasis ?
                resumeBlackboxGraph(dynamicBasis.checkpoint, str(dynamicBasis.digest)).checkpoint.states.map(state => state.stateId) : []);
            const sourceChecks = draft.packet.sources.map(source => {
                const pinned = files.get(source.locator.replace(/:\d+(?:-\d+)?$/u, ''));
                if (pinned && pinned !== source.digest)
                    return fail('project-explore-source-digest-mismatch');
                const sameArtifact = source.kind === 'observation' && previous?.id === source.digest;
                if (sameArtifact && dynamicBasis) {
                    if (!source.locator.startsWith('state:') || !stateIds.has(source.locator.slice(6)))
                        return fail('project-explore-state-anchor-mismatch');
                    return { id: source.id, state: 'state-graph-linked-unattested' };
                }
                return { id: source.id, state: pinned ? 'indexed-bytes-match' : sameArtifact && previous?.kind === 'page-graph' ? 'page-graph-linked-unattested' : 'declared-only' };
            });
            output('packet', { packet: draft.packet, digest: draft.digest, outline: draft.outline, summary: draft.summary, sourceChecks,
                assets: draft.entries.map(e => ({ path: e.path, value: bytesToJson(e.bytes) })),
                basis: previous ? { id: previous.id, kind: previous.kind } : null, defensive: safeguards });
        }
        else if (op === 'scope' && one && two) {
            const a = stored(project, one, 'packet');
            output('scope', prepareProjectScope(a.id, packetCases(a.data).map(c => str(c.id)), bytesToJson(loadReviewFile(two, 64 * 1024))));
        }
        else if (op === 'scope-signing' && one && two) {
            const scope = stored(project, one, 'scope').data;
            const m = asRecord(bytesToJson(loadReviewFile(two, 4096)));
            const { reviewerId, issuedAtMs, expiresAtMs, nonce } = m;
            if (Object.keys(m).sort().join(',') !== 'expiresAtMs,issuedAtMs,nonce,reviewerId' ||
                typeof issuedAtMs !== 'number' || typeof expiresAtMs !== 'number')
                return fail();
            emit({ kind: op, data: prepareDetachedScopeReview(scope, str(reviewerId), issuedAtMs, expiresAtMs, str(nonce)) });
        }
        else if ((op === 'scope-check' || op === 'scope-handoff' || op === 'scope-check-files') && one && two && parsed.values.reviewer && parsed.values['public-key']) {
            const scope = stored(project, one, 'scope').data;
            const receipt = loadReviewFile(two, 4096);
            // 人工独立获取公钥才有信任意义。此通道不建立信任根，也不签名或写入正式回执。
            const trust = { reviewerId: parsed.values.reviewer, publicKeyPem: loadReviewFile(parsed.values['public-key'], 1024).toString('utf8') };
            const now = Date.now();
            const plan = op === 'scope-check' ? undefined : bytesToJson(loadReviewFile(str(parsed.values.plan), 64 * 1024));
            const data = op === 'scope-check' ? verifyDetachedScopeReview(scope, receipt, trust, now) :
                op === 'scope-check-files' ? inspectScopeHandoffBytes(scope, receipt, explicitScopePublicTrust(trust), plan, loadReviewFile(str(parsed.values['plan-file']), 1024 * 1024), loadReviewFile(str(parsed.values['script-file']), 1024 * 1024), now) :
                    bindProjectScopeHandoff(scope, receipt, explicitScopePublicTrust(trust), plan, now);
            emit({ kind: op, trust: 'operator-supplied-key', productionTrustEstablished: false,
                actualPlanOrScriptBytesVerified: op === 'scope-check-files', data });
        }
        else if (op === 'show' && one && !two) {
            const a = stored(project, one);
            emit({ artifact: a.kind === 'scope-receipt' ? { id: a.id, kind: a.kind, scopeReview: 'stored-not-reverified' } : a,
                ...((a.kind === 'assertion-draft-view' || a.kind === 'merged-assertion-draft') ? { assertionReview: 'stored-not-reverified' } : {}) });
        }
        else if (op === 'export' && one && !two && format && out) {
            if (basename(out) !== out || !out.endsWith('.' + (format === 'outline' ? 'json' : format)))
                return fail();
            const a = stored(project, one, 'packet');
            writeExplorerExport(project, out, exportPacket(a.data, format));
            emit({ path: '.testops/explorer/exports/' + out, artifactId: a.id });
        }
        else {
            io.stderr(help);
            return ExitCode.Usage;
        }
        return ExitCode.Success;
    }
    catch (e) {
        const message = e instanceof Error && /^[a-z0-9-]{3,80}$/u.test(e.message) ? e.message : 'project-explore-rejected';
        emit({ outcome: 'rejected', reason: message });
        return ExitCode.Failure;
    }
}
