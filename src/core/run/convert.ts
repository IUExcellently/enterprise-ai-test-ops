// 把 Reporter 事件转换为执行记录与证据描述（spec "执行记录与状态转换"，design D5、D7）。纯函数。
import {
  deriveExecutionStatus,
  type Actor,
  type AttemptStatus,
  type Evidence,
  type ExecutionAssertion,
  type ExecutionAttempt,
  type ExecutionRecord,
  type ExecutionStep,
  type PinnedRef,
} from '../assets/index.js';
import type { ReportedAttachment, ReportedResult, ReportedStep } from './events.js';
import { REDACTION_METHOD, redactText, toShortText, toText } from './safety.js';

/** 需要由适配层落盘的证据：二进制附件复制源文件，日志写入脱敏后的文本。大小与摘要在落盘后由适配层根据实际文件填写。 */
export type EvidencePlan = Omit<Evidence, 'size' | 'digest'> & {
  readonly source:
    | { readonly kind: 'file'; readonly path: string }
    | { readonly kind: 'text'; readonly text: string }
    /** 文本附件：由适配层读取后按同一套规则脱敏再写入（spec "敏感数据保护"：原值不得出现在运行目录的文本文件中）。 */
    | { readonly kind: 'redact-file'; readonly path: string; readonly secrets: readonly string[] };
};

/** 按文本处理的附件类型：可以脱敏，因此不原样复制。 */
export function isTextMediaType(mediaType: string): boolean {
  return mediaType.startsWith('text/') || mediaType === 'application/json' || mediaType.endsWith('+json');
}

export interface ConvertInput {
  readonly runId: string;
  readonly project?: string;
  readonly items: readonly { readonly testCase: PinnedRef; readonly tests: ReadonlyMap<string, string> }[];
  /** Playwright 测试 ID 到该测试全部结果（按 retry 排序前的原始顺序）。 */
  readonly results: ReadonlyMap<string, readonly ReportedResult[]>;
  /** 运行是否正常结束（Reporter 写出了 end 且状态不是中断或超时）。 */
  readonly completed: boolean;
  readonly abortMessage?: string;
  readonly executedBy: Actor;
  readonly secrets: readonly string[];
  readonly newId: (kind: 'ExecutionRecord' | 'Evidence') => string;
  readonly now: () => string;
}

const TIME_LIMIT = 'timeout';

/** 一次尝试：状态、错误、步骤与断言。 */
function toAttempt(result: ReportedResult, number: number, secrets: readonly string[]): ExecutionAttempt {
  const steps: ExecutionStep[] = [];
  let assertionNo = 0;
  const assertion = (s: ReportedStep): ExecutionAssertion => {
    assertionNo += 1;
    // 断言标题可能是用户写的自定义消息，同样需要脱敏
    const description = toShortText(redactText(s.title, secrets), '断言');
    return {
      id: `a${assertionNo}`,
      description,
      expected: toText(redactText(s.title, secrets), '断言成立'),
      actual: s.error === undefined ? '断言成立' : toText(redactText(s.error, secrets), '断言失败', 2000),
      passed: s.error === undefined,
    };
  };
  const body: ExecutionAssertion[] = [];
  // 只把 test.step 当作步骤；断言只取直接出现的 expect，不进入 expect 的子步骤（toPass、poll 内部的失败重试不是最终结果）
  const visit = (nodes: readonly ReportedStep[], into: ExecutionAssertion[]) => {
    for (const n of nodes) {
      if (n.category === 'expect') {
        into.push(assertion(n));
      } else {
        const own: ExecutionAssertion[] = [];
        const index = steps.length;
        steps.push({ id: `s${index + 1}`, title: toShortText(redactText(n.title, secrets), '步骤'), status: 'Passed' });
        visit(n.steps, own);
        const failed = own.some((a) => !a.passed) || n.error !== undefined;
        steps[index] = { id: `s${index + 1}`, title: toShortText(redactText(n.title, secrets), '步骤'), status: failed ? (own.some((a) => !a.passed) ? 'Failed' : 'Error') : 'Passed', ...(own.length ? { assertions: own } : {}) };
      }
    }
  };
  visit(result.steps, body);
  if (body.length > 0 || steps.length === 0) {
    steps.unshift({ id: 'body', title: '测试主体', status: body.some((a) => !a.passed) ? 'Failed' : 'Passed', ...(body.length ? { assertions: body } : {}) });
  }
  const allAssertions = steps.flatMap((s) => s.assertions ?? []);
  const anyFailed = allAssertions.some((a) => !a.passed);
  const firstError = result.errors[0] === undefined ? undefined : toText(redactText(result.errors[0], secrets), '未知错误');
  const startedAt = new Date(Date.parse(result.startTime)).toISOString();
  const finishedAt = new Date(Date.parse(result.startTime) + Math.round(result.duration)).toISOString();
  const base = { number, startedAt, finishedAt };

  let status: AttemptStatus;
  let extra: Partial<ExecutionAttempt> = {};
  switch (result.status) {
    case 'passed':
      if (allAssertions.length > 0 && !anyFailed) status = 'Passed';
      else {
        // 没有断言的"通过"不能证明任何行为，按 Error 记录（spec：不允许没有有效断言的测试被认定为 Passed）
        status = 'Error';
        extra = { error: { type: 'no-assertions', message: '测试执行结束但没有记录到任何断言，不能判为通过' } };
      }
      break;
    case 'failed':
      if (anyFailed) {
        status = 'Failed';
        if (firstError !== undefined) extra = { error: { type: 'assertion-failed', message: firstError } };
      } else {
        status = 'Error';
        extra = { error: { type: 'exception', message: firstError ?? '测试失败，但没有失败的断言' } };
      }
      break;
    case 'timedOut':
      status = 'Error';
      extra = { error: { type: TIME_LIMIT, message: firstError ?? '测试超时' } };
      break;
    case 'interrupted':
      status = 'Error';
      extra = { error: { type: 'interrupted', message: firstError ?? '测试被中断' } };
      break;
    case 'skipped': {
      status = 'Skipped';
      const note = result.annotations.find((a) => a.type === 'skip' || a.type === 'fixme')?.description;
      extra = { reason: { category: 'skipped', message: toText(redactText(note ?? '', secrets), 'Playwright 测试被跳过') } };
      break;
    }
  }
  // 跳过的尝试没有执行任何步骤，不记录步骤，避免出现"通过"的步骤
  return { ...base, status, steps: status === 'Skipped' ? [] : steps, ...extra };
}

/** 附件类型映射（design D7）。 */
function evidenceTypeOf(a: ReportedAttachment): Evidence['type'] {
  if (a.name === 'trace') return 'trace';
  if (a.name.includes('error-context')) return 'dom-snapshot';
  if (a.contentType.startsWith('image/')) return 'screenshot';
  if (a.contentType.startsWith('video/')) return 'video';
  return 'other';
}

const MEDIA_TYPE = /^[a-z0-9][a-z0-9!#$&^_.+-]*\/[a-z0-9][a-z0-9!#$&^_.+-]*$/;
const safeName = (name: string) => name.replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^[._-]+/, '').slice(0, 80) || 'file';

/**
 * 转换整次运行。计划内每个"用例 x 配置"恰好产生一条执行记录；没有结果的写 Not Run。
 */
export function convertRun(input: ConvertInput): { executions: ExecutionRecord[]; evidence: EvidencePlan[] } {
  const executions: ExecutionRecord[] = [];
  const evidence: EvidencePlan[] = [];
  const recordedAt = input.now();
  const project = input.project === undefined ? {} : { project: input.project };
  for (const item of input.items) {
    for (const [configuration, testId] of [...item.tests.entries()].sort(([a], [b]) => (a < b ? -1 : 1))) {
      const id = input.newId('ExecutionRecord');
      const results = [...(input.results.get(testId) ?? [])].sort((a, b) => a.retry - b.retry);
      const common = { schemaVersion: 1 as const, kind: 'ExecutionRecord' as const, id, ...project, run: { id: input.runId }, testCase: item.testCase, configuration, executedBy: input.executedBy, recordedAt };
      if (results.length === 0) {
        executions.push({
          ...common,
          status: 'Not Run',
          reason: {
            category: 'not-executed',
            message: input.completed ? 'Playwright 没有报告该测试的结果' : `运行在该测试完成前中止${input.abortMessage ? `：${input.abortMessage}` : ''}`,
          },
          attempts: [],
        });
        continue;
      }
      const attempts = results.map((r, i) => toAttempt(r, i + 1, input.secrets));
      const status = deriveExecutionStatus(attempts) ?? 'Error';
      const last = attempts.at(-1);
      const reason =
        status === 'Error' || status === 'Skipped' || status === 'Blocked'
          ? (last?.reason ?? { category: last?.error?.type ?? 'error', message: last?.error?.message ?? '执行出错' })
          : undefined;
      executions.push({
        ...common,
        status,
        ...(reason ? { reason } : {}),
        startedAt: attempts[0]?.startedAt ?? recordedAt,
        finishedAt: last?.finishedAt ?? recordedAt,
        attempts,
      });

      results.forEach((r, i) => {
        const attempt = i + 1;
        const dir = `artifacts/${id}/a${attempt}`;
        const meta = { schemaVersion: 1 as const, kind: 'Evidence' as const, ...project, run: { id: input.runId }, execution: { id }, attempt, createdAt: recordedAt, recordedBy: input.executedBy };
        r.attachments.forEach((a, k) => {
          const mediaType = MEDIA_TYPE.test(a.contentType.split(';')[0]?.trim() ?? '') ? (a.contentType.split(';')[0]?.trim() ?? '') : 'application/octet-stream';
          const location = { path: `${dir}/${k + 1}-${safeName(a.path.split(/[\\/]/).pop() ?? a.name)}` };
          if (isTextMediaType(mediaType)) {
            // 错误上下文等文本附件可能包含页面内容和输入值：脱敏后写入，仍按机密处理
            evidence.push({
              ...meta,
              id: input.newId('Evidence'),
              type: evidenceTypeOf(a),
              nature: 'derived',
              description: toText(`Playwright 附件 ${a.name}（已按规则脱敏）`, 'Playwright 附件'),
              location,
              mediaType,
              redaction: { status: 'redacted', method: REDACTION_METHOD },
              classification: 'confidential',
              source: { kind: 'redact-file', path: a.path, secrets: input.secrets },
            });
            return;
          }
          evidence.push({
            ...meta,
            id: input.newId('Evidence'),
            type: evidenceTypeOf(a),
            nature: 'raw',
            description: toText(`Playwright 附件 ${a.name}`, 'Playwright 附件'),
            location,
            mediaType,
            // 截图、Trace、录像无法可靠脱敏：一律机密、未脱敏，不得对外传输（spec "敏感数据保护"）
            redaction: { status: 'unredacted' },
            classification: 'confidential',
            source: { kind: 'file', path: a.path },
          });
        });
        const output = [r.stdout && `--- stdout ---\n${r.stdout}`, r.stderr && `--- stderr ---\n${r.stderr}`].filter(Boolean).join('\n');
        if (output.trim() !== '') {
          evidence.push({
            ...meta,
            id: input.newId('Evidence'),
            type: 'log',
            nature: 'derived',
            description: '测试的标准输出与标准错误（已按规则脱敏）',
            location: { path: `${dir}/output.log` },
            mediaType: 'text/plain',
            redaction: { status: 'redacted', method: REDACTION_METHOD },
            classification: 'internal',
            source: { kind: 'text', text: redactText(output, input.secrets) },
          });
        }
      });
    }
  }
  return { executions, evidence };
}
