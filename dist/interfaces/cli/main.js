import { parseArgs } from 'node:util';
import { ExitCode } from '../../shared/exit-codes.js';
import { runAssessment } from './assessment.js';
import { runBootstrap } from './bootstrap.js';
import { runSetup } from './setup.js';
import { runSkills } from './skills.js';
import { runRun } from './run.js';
import { runTrace } from './trace.js';
import { runTableCorePreflight } from './table-core-preflight.js';
import { runTableReview } from './table-review.js';
import { runImportCases } from "./import-cases.js";
import { runDraft } from './draft.js';
import { runLifecycle } from './lifecycle.js';
import { runException } from './exception.js';
import { runPlan } from './plan.js';
import { runWebFormalReview } from './web-formal-review.js';
import { runWebPlanReview } from './web-plan-review.js';
import { runApiPlan } from './api-plan.js';
import { runReviewBundle } from './review-bundle.js';
import { runTaskSnapshot } from './task-snapshot.js';
import { runRegression } from './regression.js';
import { runEvidenceHold, runEvidenceRetention } from './evidence-retention.js';
import { runValidate } from './validate.js';
const HELP_TEXT = (ctx) => [
    `${ctx.name} ${ctx.version}`,
    '',
    '用法：',
    '  testops [选项]',
    '  testops <命令> [参数]',
    '',
    '命令：',
    '  browser <操作>   本机专用 Chrome 会话与设备模拟（开发测试）',
    '  setup --project <dir> --tool <tool> [--apply]   预演或执行项目接入',
    '  skills install|status|uninstall --tool <tool> --project <dir>   项目级 Skill 接入',
    '  lifecycle <操作> --prefix <dir> [--apply]   专用前缀安装管理',
    '  exception <run-dir> --digest | <审签参数>   核验独立例外记录',
    '  plan <plan.json> --preview | --approved-sha256 <digest>   声明式功能测试',
    '  web-formal-review <plan.json> …   仅生成含资产与执行器指纹的待审材料',
    '  web-plan-review <plan.json> --target <地址> --viewport <宽x高>   只读 Web 计划审核',
    '  api-plan <plan.json> --preview | --approved-sha256 <digest>   合成 API 只读计划（实验）',
    '  init <project-dir> [--dry-run] [--json]   创建独立测试区',
    '  doctor [--project <dir>] [--profile core|web] [--json]   只读环境诊断',
    '  efficient-test <操作>   源码索引与测试方式建议，不授权或运行',
    '  regression-source <base SHA> <target SHA> <mapping.json>   从本地源码生成待审回归建议',
    '  regression-impact <base SHA> <target SHA> <mapping.json>   只读建议变更回归范围',
    '  regression <before> <after> --case <id> --configuration <id>   只读核验回归',
    '  evidence-hold <run-dir> --reason <理由> [--apply]   预览或登记本地证据保留锁',
    '  evidence-retention <run-dir> [--hold] [--json]   只读预演证据保留',
    '  gate <run-dir> [--json]     对运行快照执行质量门禁',
    '  report <run-dir> [--format json|markdown|html|junit]   生成测试报告',
    '  task-snapshot prepare|resume [--json]   建立或只读恢复待审核任务',
    '  product-review <操作>   只读诊断工作器或复核工程材料',
    '  joint-report            独立核对业务与 UI 工程报告，不改变正式门禁',
    '  ui-fidelity-lab         固定离线合成 UI 高保真工程测试',
    '  reviewed-runtime        查询或提交托管方已登记的本机合成任务',
    '  reviewed-batch           查询或提交托管方已登记的本机合成批次',
    '  reviewed-batch-report    核对并导出已固定的合成批次投影，不执行',
    '  project-explore <操作>   只读索引、黑盒预审、生成用例与范围草案',
    '  review-bundle review.json [--json]   只读生成审核绑定摘要（不批准、不执行）',
    '  table-core-consumer <input.json> …   审核或独立授权执行固定合成表格场景',
    '  table-batch-preflight <batch.json>   只读生成固定合成表格批次审核绑定',
    '  table-core-preflight <input.json>   只读生成合成表格 Core 审核绑定',
    '  table-review <manifest> …   只读生成表格来源和脚本审核材料',
    '  import-cases <file> --mapping|--batch-mapping <json> [--out <new-dir> --apply] [--json]   导入待审表格用例',
    '  draft <outline.json> --out <new-dir> [--dry-run] [--json]   创建待审资产草案',
    '  trace <assets-dir> [--json]    只读查看需求、验收及用例的追溯关系',
    '  validate <path> [--json]   校验测试资产文件（运行 testops validate --help 查看说明）',
    '  run <assets-dir> ...       执行已自动化的 Playwright 测试并记录证据（运行 testops run --help 查看说明）',
    '',
    '选项：',
    '  -v, --version   输出版本号',
    '  -h, --help      输出本帮助',
    '',
    '',
].join('\n');
/**
 * 解析参数并执行，返回退出码。
 * 本函数不调用 process.exit，由入口脚本决定何时退出，便于测试。
 */
export function runCli(argv, ctx, io, signal) {
    // 子命令自己解析参数；这里只做分发，不引入 CLI 框架（完整的命令体系由后续 Change 建设）
    if (argv[0] === 'browser')
        return import('./browser.js').then(m => m.runBrowser(argv.slice(1), io, signal));
    if (argv[0] === 'lifecycle')
        return runLifecycle(argv.slice(1), io);
    if (argv[0] === 'exception')
        return runException(argv.slice(1), io);
    if (argv[0] === 'plan')
        return runPlan(argv.slice(1), ctx, io);
    if (argv[0] === 'web-formal-review')
        return runWebFormalReview(argv.slice(1), io);
    if (argv[0] === 'web-plan-review')
        return runWebPlanReview(argv.slice(1), io);
    if (argv[0] === 'api-plan')
        return runApiPlan(argv.slice(1), io, signal);
    if (argv[0] === 'setup')
        return runSetup(argv.slice(1), ctx, io);
    if (argv[0] === 'skills')
        return runSkills(argv.slice(1), io);
    if (argv[0] === 'init' || argv[0] === 'doctor')
        return runBootstrap(argv[0], argv.slice(1), io);
    if (argv[0] === 'gate' || argv[0] === 'report')
        return runAssessment(argv[0], argv.slice(1), io);
    if (argv[0] === 'efficient-test')
        return import('./efficient-testing.js').then(m => m.runEfficientTesting(argv.slice(1), io));
    if (argv[0] === 'regression-source')
        return import('./regression-source.js').then(m => m.runRegressionSource(argv.slice(1), io));
    if (argv[0] === 'regression-impact')
        return import('./regression-impact.js').then(m => m.runRegressionImpact(argv.slice(1), io));
    if (argv[0] === 'regression')
        return runRegression(argv.slice(1), io);
    if (argv[0] === 'evidence-hold')
        return runEvidenceHold(argv.slice(1), io);
    if (argv[0] === 'evidence-retention')
        return runEvidenceRetention(argv.slice(1), io);
    if (argv[0] === 'task-snapshot')
        return runTaskSnapshot(argv.slice(1), io);
    if (argv[0] === 'product-review')
        return import('./product-review.js').then(m => m.runProductReview(argv.slice(1), io, signal));
    if (argv[0] === 'joint-report')
        return import('./joint-report.js').then(m => m.runJointReport(argv.slice(1), io));
    if (argv[0] === 'ui-fidelity-lab')
        return import('./ui-fidelity-lab.js').then(m => m.runUiFidelityLab(argv.slice(1), io, signal));
    if (argv[0] === 'reviewed-runtime')
        return import('./reviewed-runtime.js').then(m => m.runReviewedRuntime(argv.slice(1), io));
    if (argv[0] === 'reviewed-batch')
        return import('./reviewed-batch.js').then(m => m.runReviewedBatch(argv.slice(1), io));
    if (argv[0] === 'reviewed-batch-report')
        return import('./reviewed-batch-report.js').then(m => m.runReviewedBatchReport(argv.slice(1), io));
    if (argv[0] === 'project-explore')
        return import('./project-explore.js').then(m => m.runProjectExplore(argv.slice(1), io, signal));
    if (argv[0] === 'review-bundle')
        return runReviewBundle(argv.slice(1), io);
    if (argv[0] === 'table-core-consumer')
        return import('./table-core-consumer.js').then(m => m.runTableCoreConsumer(argv.slice(1), ctx, io, signal));
    if (argv[0] === 'table-batch-preflight')
        return import('./table-batch-preflight.js').then(m => m.runTableBatchPreflight(argv.slice(1), io));
    if (argv[0] === 'table-core-preflight')
        return runTableCorePreflight(argv.slice(1), io);
    if (argv[0] === 'table-review')
        return runTableReview(argv.slice(1), io);
    if (argv[0] === 'import-cases')
        return runImportCases(argv.slice(1), io);
    if (argv[0] === 'draft')
        return runDraft(argv.slice(1), ctx, io);
    if (argv[0] === 'trace')
        return runTrace(argv.slice(1), ctx, io);
    if (argv[0] === 'validate')
        return runValidate(argv.slice(1), ctx, io);
    // run 是长任务，返回 Promise；其他命令保持同步，已有调用方式不变
    if (argv[0] === 'run')
        return runRun(argv.slice(1), ctx, io, signal);
    let parsed;
    try {
        parsed = parse(argv);
    }
    catch (error) {
        // parseArgs 在遇到未知参数时抛出 TypeError，这里统一转为用法错误
        const message = error instanceof Error ? error.message : String(error);
        io.stderr(`错误：${message}\n运行 testops --help 查看用法。\n`);
        return ExitCode.Usage;
    }
    const [firstPositional] = parsed.positionals;
    if (firstPositional !== undefined) {
        io.stderr(`错误：'${firstPositional}' 不是已知命令。\n运行 testops --help 查看用法。\n`);
        return ExitCode.Usage;
    }
    if (parsed.values.version === true) {
        io.stdout(`${ctx.version}\n`);
        return ExitCode.Success;
    }
    // 未给任何参数时也输出帮助，避免用户面对无输出的命令
    io.stdout(HELP_TEXT(ctx));
    return ExitCode.Success;
}
function parse(argv) {
    return parseArgs({
        args: [...argv],
        allowPositionals: true,
        strict: true,
        options: {
            version: { type: 'boolean', short: 'v' },
            help: { type: 'boolean', short: 'h' },
        },
    });
}
