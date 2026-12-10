// AI TestOps 的 Playwright Reporter（design D2）。由 Playwright 在用户项目的测试进程中加载。
// 约束：
// - 运行时不导入任何模块之外的代码（只用类型与 Node 内置模块），这样无论从 dist/ 还是源码加载都不依赖 AI TestOps 的其他文件；
// - 每个事件同步追加一行 JSON：进程被终止时，已经结束的测试结果仍然留在文件中；
// - 不采集 pw:api 步骤：它们的标题可能包含 fill 的输入值（例如密码）。
import { appendFileSync } from 'node:fs';
import type { FullConfig, FullResult, Reporter, Suite, TestCase, TestError, TestResult, TestStep } from '@playwright/test/reporter';

/** 必须与 src/core/run/events.ts 中的 REPORTER_EVENT_VERSION 一致（有测试检查）。 */
export const EVENT_VERSION = 1;
const MAX_TEXT = 200_000;
/** 这些类别的子步骤是夹具、钩子或断言内部的实现细节，不进入执行记录。 */
const OPAQUE = new Set(['hook', 'fixture', 'expect']);

interface StepOut {
  title: string;
  category: 'test.step' | 'expect';
  error?: string;
  steps: StepOut[];
}

function errorText(e: TestError | undefined): string | undefined {
  if (!e) return undefined;
  return (e.message ?? e.value ?? '未知错误').slice(0, MAX_TEXT);
}

/** 只保留 test.step 与 expect；其他类别的步骤被"展开"，其中的 test.step 与 expect 提升到上一层。 */
function keepSteps(steps: readonly TestStep[]): StepOut[] {
  const out: StepOut[] = [];
  for (const s of steps) {
    if (s.category === 'test.step' || s.category === 'expect') {
      const error = errorText(s.error);
      out.push({ title: s.title, category: s.category, ...(error === undefined ? {} : { error }), steps: s.category === 'expect' ? [] : keepSteps(s.steps) });
    } else if (!OPAQUE.has(s.category)) {
      out.push(...keepSteps(s.steps));
    }
  }
  return out;
}

const joinOutput = (chunks: readonly (string | Buffer)[]) => chunks.map((c) => (typeof c === 'string' ? c : c.toString('utf8'))).join('').slice(0, MAX_TEXT);

export default class TestopsReporter implements Reporter {
  private readonly output: string;

  constructor() {
    const output = process.env['TESTOPS_REPORTER_OUTPUT'];
    if (!output) throw new Error('AI TestOps Reporter 需要环境变量 TESTOPS_REPORTER_OUTPUT，请通过 testops run 执行');
    this.output = output;
  }

  private write(event: Record<string, unknown>): void {
    appendFileSync(this.output, `${JSON.stringify({ v: EVENT_VERSION, ...event })}\n`);
  }

  printsToStdio(): boolean {
    return false;
  }

  onBegin(config: FullConfig, suite: Suite): void {
    this.write({
      type: 'begin',
      playwrightVersion: config.version,
      projects: config.projects.map((p) => ({
        name: p.name,
        browserName: p.use.browserName ?? p.use.defaultBrowserType,
        viewport: p.use.viewport ?? undefined,
        isMobile: p.use.isMobile === true,
      })),
      tests: suite.allTests().map((t) => ({ id: t.id, title: t.title, tags: t.tags, project: t.parent.project()?.name ?? '', file: t.location.file })),
    });
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    this.write({
      type: 'testEnd',
      testId: test.id,
      result: {
        retry: result.retry,
        status: result.status,
        startTime: result.startTime.toISOString(),
        duration: result.duration,
        errors: result.errors.map((e) => errorText(e) ?? '未知错误'),
        attachments: result.attachments.flatMap((a) => (a.path ? [{ name: a.name, contentType: a.contentType, path: a.path }] : [])),
        stdout: joinOutput(result.stdout),
        stderr: joinOutput(result.stderr),
        steps: keepSteps(result.steps),
        annotations: result.annotations.map((a) => ({ type: a.type, ...(a.description === undefined ? {} : { description: a.description }) })),
      },
    });
  }

  onError(error: TestError): void {
    this.write({ type: 'error', message: errorText(error) ?? '未知错误' });
  }

  onEnd(result: FullResult): void {
    this.write({ type: 'end', status: result.status });
  }
}
