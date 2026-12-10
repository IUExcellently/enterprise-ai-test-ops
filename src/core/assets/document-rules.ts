import { ledgerProblems } from './defect-ledger.js';
import type { AssetDocument, ExecutionRecord, TestRun } from './generated/types.js';
import { issue, pointerOf, type Issue } from './issues.js';
import { kindOfId } from './kinds.js';
import { listReferences } from './references.js';
import { deriveExecutionStatus, STATUSES_WITHOUT_ATTEMPTS } from './status.js';

/**
 * 文档内规则：只看单个文档就能确定的跨字段约束（design D11）。
 * 这些规则写在代码里而不是 Schema 里，因为它们需要推导或比较多个字段。
 */
export function checkDocumentRules(doc: AssetDocument, file: string): Issue[] {
  const out: Issue[] = [];
  const err = (code: Issue['code'], pointer: string, message: string) =>
    out.push(issue('error', code, file, message, { pointer, assetId: doc.id }));

  // 引用的 ID 前缀与字段要求的种类不符：不需要查找目标即可确定，单文件模式下也能发现
  for (const ref of listReferences(doc).references) {
    const actual = kindOfId(ref.id);
    if (actual !== ref.expectedKind) {
      err('reference-kind-mismatch', ref.pointer, `此处应引用 ${ref.expectedKind}，但 ${ref.id} 是 ${actual ?? '未知种类'}`);
    }
  }

  if ('review' in doc) {
    // 批准人只能是人类由 Schema 保证；这里再拦住"AI 创建者以人类身份批准自己"的情况
    const creator = doc.origin.createdBy;
    const approver = doc.review.approval?.by;
    if (creator.type === 'ai' && approver && approver.id === creator.id) {
      err('review-self-approval', '/review/approval/by/id', 'AI 创建的资产不能由同一参与者批准');
    }
  }

  switch (doc.kind) {
    case 'TestCase':
      checkUnique(doc.steps.map((s) => s.id), (i) => pointerOf('steps', i, 'id'), '步骤 ID', err);
      break;
    case 'QualityGatePolicy':
      checkUnique(doc.rules.map((r) => r.id), (i) => pointerOf('rules', i, 'id'), '规则 ID', err);
      break;
    case 'TestRun':
      checkRun(doc, err);
      break;
    case 'ExecutionRecord':
      checkExecution(doc, err);
      break;
    default:
      break;
  }
  return out;
}

type Report = (code: Issue['code'], pointer: string, message: string) => void;

function checkUnique(values: readonly string[], pointerAt: (index: number) => string, label: string, err: Report): void {
  const seen = new Set<string>();
  values.forEach((v, i) => {
    if (seen.has(v)) err('duplicate-local-id', pointerAt(i), `${label} ${v} 重复`);
    seen.add(v);
  });
}

function checkTimeOrder(start: string | undefined, end: string | undefined, pointer: string, err: Report): void {
  if (start === undefined || end === undefined) return;
  if (Date.parse(end) < Date.parse(start)) err('time-order', pointer, '结束时间早于开始时间');
}

function checkRun(run: TestRun, err: Report): void {
  const api = run.execution?.reviewedApi;
  if ((run.labels ?? []).includes('reviewed-synthetic-api') !== (api !== undefined) ||
      (api && (run.purpose !== 'formal' || run.plan.length !== 1 || run.configurations.length !== 1 ||
        !run.execution?.scripts?.some(s => s.path === 'approved-api.mjs' && s.digest === api.sourceDigest)))) {
    err('reviewed-api-inconsistent', '/execution/reviewedApi', '正式 API 摘要、单用例范围与执行原稿不一致');
  }
  const declarative = run.execution?.declarativeApi;
  const planFiles = run.execution?.scripts?.filter((s) => s.path === 'approved-plan.json') ?? [];
  if ((run.labels ?? []).includes('declarative-api-plan') !== !!declarative ||
      (declarative && (api || run.purpose !== 'formal' || run.configurations.length !== 1 ||
        run.plan.length !== 1 || run.plan[0]?.configurations.length !== 1 ||
        planFiles.length !== 1 || planFiles[0]?.digest !== declarative.planDigest ||
        !planFiles[0]?.size))) {
    err('declarative-api-inconsistent', '/execution/declarativeApi', '声明式 API 运行必须绑定唯一正式用例、配置和已审核计划原件的摘要');
  }
  if (run.baseline?.defectLedger) for(const problem of ledgerProblems(run.baseline.defectLedger,run.project,run.startedAt)) err('defect-ledger-invalid','/baseline/defectLedger',problem);
  const web = run.execution?.declarativeWeb;
  const webFiles = run.execution?.scripts?.filter((s) => s.path === 'approved-web-plan.json') ?? [];
  const webProjects = run.plan[0]?.configurations ?? [];
  if ((run.labels ?? []).includes('declarative-web-plan') !== !!web || (webFiles.length > 0 && !web) ||
      (web && (api || declarative || run.purpose !== 'formal' || run.plan.length !== 1 ||
        run.configurations.length < 1 || run.configurations.length > 4 ||
        webProjects.length !== run.configurations.length || new Set(webProjects).size !== webProjects.length ||
        run.configurations.some(({id,browser,viewport}) => !viewport || browser?.name !== 'chromium' ||
          viewport.width < 240 || viewport.width > 1920 || viewport.height < 240 || viewport.height > 1440 ||
          id !== 'web-' + viewport.width + 'x' + viewport.height || !webProjects.includes(id)) ||
        webFiles.length !== 1 || webFiles[0]?.size === 0 || webFiles[0]?.digest !== web.planDigest ||
        new Set([web.planDigest, web.reviewDigest, web.executionDigest]).size !== 3))) {
    err('declarative-web-inconsistent', '/execution/declarativeWeb', '声明式 Web 运行必须绑定唯一正式用例、完整 Chromium 视口矩阵及不同域的审核、执行和计划原件摘要');
  }

  const scenario=web?.scenarioBinding;
  if(scenario&&(!(run.labels??[]).includes('declarative-web-scenario')||scenario.executionDigest!==web.executionDigest||
    scenario.maxPostRequests>scenario.maxRequests)){
    err('declarative-web-inconsistent','/execution/declarativeWeb/scenarioBinding','多页面旁车必须绑定同一正式执行摘要和有效预算');
  }

  checkUnique(run.configurations.map((c) => c.id), (i) => pointerOf('configurations', i, 'id'), '配置 ID', err);
  checkUnique(run.plan.map((p) => p.testCase.id), (i) => pointerOf('plan', i, 'testCase', 'id'), '计划中的用例', err);
  const configIds = new Set(run.configurations.map((c) => c.id));
  run.plan.forEach((item, i) =>
    item.configurations.forEach((c, j) => {
      if (!configIds.has(c)) err('run-configuration-unknown', pointerOf('plan', i, 'configurations', j), `配置 ${c} 不在本运行的配置矩阵中`);
    }),
  );
  checkTimeOrder(run.startedAt, run.finishedAt, '/finishedAt', err);
}

function checkExecution(exe: ExecutionRecord, err: Report): void {
  exe.attempts.forEach((a, i) => {
    if (a.number !== i + 1) {
      err('attempt-number-sequence', pointerOf('attempts', i, 'number'), `尝试编号必须从 1 连续递增，此处应为 ${i + 1}`);
    }
    checkTimeOrder(a.startedAt, a.finishedAt, pointerOf('attempts', i, 'finishedAt'), err);
    checkUnique(a.steps.map((s) => s.id), (j) => pointerOf('attempts', i, 'steps', j, 'id'), '步骤 ID', err);
    const assertions = a.steps.flatMap((s) => s.assertions ?? []);
    if (a.status === 'Passed' && (assertions.length === 0 || assertions.some((x) => !x.passed))) {
      err('attempt-assertions-inconsistent', pointerOf('attempts', i, 'status'), 'Passed 的尝试必须至少有一条断言，且全部通过');
    }
    if (a.status === 'Failed' && !assertions.some((x) => !x.passed)) {
      err('attempt-assertions-inconsistent', pointerOf('attempts', i, 'status'), 'Failed 的尝试必须至少有一条未通过的断言；执行设施出错应记为 Error');
    }
  });
  checkTimeOrder(exe.startedAt, exe.finishedAt, '/finishedAt', err);
  const derived = deriveExecutionStatus(exe.attempts);
  if (derived === undefined) {
    if (!STATUSES_WITHOUT_ATTEMPTS.includes(exe.status)) {
      err('status-inconsistent', '/status', `没有任何尝试时，最终状态只能是 ${STATUSES_WITHOUT_ATTEMPTS.join('、')}`);
    }
  } else if (derived !== exe.status) {
    err('status-inconsistent', '/status', `最终状态 ${exe.status} 与尝试序列推导出的 ${derived} 不一致`);
  }
}
