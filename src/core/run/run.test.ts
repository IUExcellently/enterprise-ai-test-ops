import { describe, expect, it } from 'vitest';
import { validateAssets, type AssetEntry, type ExecutionRecord } from '../assets/index.js';
import { convertRun, type ConvertInput } from './convert.js';
import { parseReporterEvents, REPORTER_EVENT_VERSION, type ReportedResult, type ReportedStep } from './events.js';
import { buildRunPlan, configurationsOf, grepForCases, type CaseCandidate } from './plan.js';
import { checkTargetEnvironment, REDACTED, redactText } from './safety.js';

const RUN = 'run-01jf3k8z9q4w7m2n5p6r8t0v1x';
const DIGEST = `sha256:${'a'.repeat(64)}`;
const expectStep = (title: string, error?: string): ReportedStep => ({ title, category: 'expect', steps: [], ...(error ? { error } : {}) });
const result = (over: Partial<ReportedResult> = {}): ReportedResult => ({
  retry: 0,
  status: 'passed',
  startTime: '2026-12-09T10:00:00.000Z',
  duration: 1200,
  errors: [],
  attachments: [],
  stdout: '',
  stderr: '',
  steps: [expectStep('Expect "toHaveText"')],
  annotations: [],
  ...over,
});

function convert(results: ReportedResult[], over: Partial<ConvertInput> = {}) {
  let n = 0;
  return convertRun({
    runId: RUN,
    items: [{ testCase: { id: 'tc-a', version: 1, digest: DIGEST }, tests: new Map([['chromium', 't1']]) }],
    results: new Map([['t1', results]]),
    completed: true,
    executedBy: { type: 'program', id: 'ai-testops' },
    secrets: [],
    newId: (kind) => `${kind === 'Evidence' ? 'ev' : 'exe'}-01jf3k8z9q4w7m2n5p6r8t${String(n++).padStart(4, '0')}`,
    now: () => '2026-12-09T10:05:00.000Z',
    ...over,
  });
}
const only = (r: { executions: ExecutionRecord[] }) => {
  expect(r.executions).toHaveLength(1);
  return r.executions[0] as ExecutionRecord;
};

/** 用资产 Schema 与文档内规则检查生成的执行记录（单文件模式）。 */
function schemaErrors(doc: unknown): string[] {
  const entry: AssetEntry = { path: 'exe.json', bytes: new TextEncoder().encode(JSON.stringify(doc)) };
  return validateAssets({ mode: 'file', entries: [entry], issues: [], files: 1 })
    .issues.filter((i) => i.severity === 'error')
    .map((i) => `${i.code}: ${i.message}`);
}

describe('执行记录与状态转换', () => {
  it('通过且有断言为 Passed，记录可通过 Schema 与文档规则', () => {
    const exe = only(convert([result()]));
    expect(exe.status).toBe('Passed');
    expect(exe.attempts[0]?.steps[0]?.assertions?.[0]).toMatchObject({ passed: true, description: 'Expect "toHaveText"' });
    expect(schemaErrors(exe)).toEqual([]);
  });

  it('没有断言的测试：尝试为 Error，原因说明没有断言，最终状态不是 Passed', () => {
    const exe = only(convert([result({ steps: [] })]));
    expect(exe.status).toBe('Error');
    expect(exe.attempts[0]?.error?.type).toBe('no-assertions');
    expect(exe.reason?.category).toBe('no-assertions');
    expect(schemaErrors(exe)).toEqual([]);
  });

  it('重试后通过：两次尝试，第 1 次 Failed 保留失败断言，最终 Flaky', () => {
    const exe = only(convert([result({ status: 'failed', errors: ['expected 5 got 4'], steps: [expectStep('Expect "toHaveCount"', 'expected 5 got 4')] }), result({ retry: 1 })]));
    expect(exe.attempts.map((a) => a.status)).toEqual(['Failed', 'Passed']);
    expect(exe.attempts[0]?.steps[0]?.assertions?.[0]).toMatchObject({ passed: false, actual: 'expected 5 got 4' });
    expect(exe.status).toBe('Flaky');
    expect(schemaErrors(exe)).toEqual([]);
  });

  it('结果乱序到达时按 retry 编号排列尝试', () => {
    const exe = only(convert([result({ retry: 1 }), result({ status: 'failed', steps: [expectStep('x', 'boom')] })]));
    expect(exe.attempts.map((a) => [a.number, a.status])).toEqual([[1, 'Failed'], [2, 'Passed']]);
  });

  it('超时、动作异常、中断为 Error 并记录错误；跳过为 Skipped 并写明原因', () => {
    expect(only(convert([result({ status: 'timedOut', errors: ['Test timeout of 15000ms exceeded'] })])).attempts[0]?.error).toMatchObject({ type: 'timeout' });
    expect(only(convert([result({ status: 'failed', errors: ['locator.click: Target closed'], steps: [expectStep('ok')] })])).attempts[0]?.error?.type).toBe('exception');
    expect(only(convert([result({ status: 'interrupted' })])).status).toBe('Error');
    const skipped = only(convert([result({ status: 'skipped', steps: [], annotations: [{ type: 'skip', description: '仅限 WebKit' }] })]));
    expect(skipped).toMatchObject({ status: 'Skipped', reason: { message: '仅限 WebKit' } });
    expect(skipped.attempts[0]?.steps).toEqual([]);
    for (const r of ['timedOut', 'interrupted', 'skipped'] as const) expect(schemaErrors(only(convert([result({ status: r, steps: [] })])))).toEqual([]);
  });

  it('test.step 映射为步骤，其中的断言归入该步骤；不进入 expect 的子步骤', () => {
    const steps: ReportedStep[] = [
      { title: '登录', category: 'test.step', steps: [expectStep('Expect "toBeVisible"')] },
      { title: 'Expect "toPass"', category: 'expect', steps: [expectStep('inner', 'first try failed')] },
    ];
    const exe = only(convert([result({ steps })]));
    expect(exe.status).toBe('Passed');
    expect(exe.attempts[0]?.steps.map((s) => [s.id, s.title, s.assertions?.length])).toEqual([
      ['body', '测试主体', 1],
      ['s1', '登录', 1],
    ]);
  });

  it('计划内没有结果：未中止时说明没有报告，中止时说明原因，都为 Not Run', () => {
    expect(only(convert([]))).toMatchObject({ status: 'Not Run', attempts: [], reason: { category: 'not-executed' } });
    const aborted = only(convert([], { completed: false, abortMessage: '整体超时' }));
    expect(aborted.reason?.message).toContain('整体超时');
    expect(schemaErrors(aborted)).toEqual([]);
  });

  it('多个配置分别产生执行记录', () => {
    const r = convert([result()], {
      items: [{ testCase: { id: 'tc-a', version: 1, digest: DIGEST }, tests: new Map([['mobile', 't2'], ['desktop', 't1']]) }],
      results: new Map([['t1', [result()]], ['t2', [result({ status: 'failed', steps: [expectStep('x', 'bad')] })]]]),
    });
    expect(r.executions.map((e) => [e.configuration, e.status])).toEqual([['desktop', 'Passed'], ['mobile', 'Failed']]);
  });
});

describe('证据描述', () => {
  it('附件按尝试分别保存，二进制证据为机密未脱敏，日志为内部已脱敏', () => {
    const attachments = [
      { name: 'screenshot', contentType: 'image/png', path: '/w/test-failed-1.png' },
      { name: 'trace', contentType: 'application/zip', path: '/w/trace.zip' },
    ];
    const r = convert([
      result({ status: 'failed', steps: [expectStep('x', 'e')], attachments, stdout: 'token=abc123456 hello' }),
      result({ retry: 1, attachments: [{ name: 'screenshot', contentType: 'image/png', path: '/w2/test-finished-1.png' }] }),
    ]);
    const exe = only(r);
    const types = r.evidence.map((e) => [e.attempt, e.type, e.classification, e.redaction.status]);
    expect(types).toEqual([
      [1, 'screenshot', 'confidential', 'unredacted'],
      [1, 'trace', 'confidential', 'unredacted'],
      [1, 'log', 'internal', 'redacted'],
      [2, 'screenshot', 'confidential', 'unredacted'],
    ]);
    expect(r.evidence.every((e) => e.execution?.id === exe.id && e.location.path.startsWith(`artifacts/${exe.id}/a`))).toBe(true);
    expect(new Set(r.evidence.map((e) => e.location.path)).size).toBe(4);
    const log = r.evidence.find((e) => e.type === 'log');
    expect(log?.source).toEqual({ kind: 'text', text: `--- stdout ---\ntoken=${REDACTED} hello` });
  });
});

describe('用例与脚本映射', () => {
  const cases: CaseCandidate[] = [
    { id: 'tc-a', version: 1, digest: DIGEST, automated: true, approved: true },
    { id: 'tc-b', version: 2, digest: DIGEST, automated: true, approved: false },
    { id: 'tc-c', version: 1, digest: DIGEST, automated: false, approved: true },
  ];
  const projects = [{ name: 'chromium' }];
  const t = (id: string, tags: string[], project = 'chromium') => ({ id, title: id, tags, project, file: '/p/a.spec.ts' });

  it('正常映射：自动化用例各对应一个测试，未批准的单独列出', () => {
    const r = buildRunPlan(cases, [t('1', ['tc-a']), t('2', ['tc-b', 'smoke']), t('3', [])], projects, [], []);
    expect(r.problems).toEqual([]);
    expect(r.items.map((i) => [i.caseId, [...i.tests.entries()]])).toEqual([['tc-a', [['chromium', '1']]], ['tc-b', [['chromium', '2']]]]);
    expect(r.unreviewed).toEqual(['tc-b']);
  });

  it('用例没有对应测试', () => {
    expect(buildRunPlan(cases, [t('1', ['tc-a'])], projects, [], []).problems).toEqual([expect.stringContaining('用例 tc-b 在项目 chromium 中没有对应')]);
  });

  it('一个测试带两个用例标签、多个测试对应同一用例、标签指向不存在的用例', () => {
    const p = buildRunPlan(cases, [t('1', ['tc-a', 'tc-b']), t('2', ['tc-a']), t('3', ['tc-a']), t('4', ['tc-b']), t('5', ['tc-zz'])], projects, [], []).problems;
    expect(p).toEqual([
      expect.stringContaining('带有多个用例标签'),
      expect.stringContaining('指向资产中不存在的用例'),
      expect.stringContaining('对应 2 个 Playwright 测试'),
    ]);
  });

  it('指定用例：不存在或未自动化时报错；项目名不是合法 ID 时报错', () => {
    expect(buildRunPlan(cases, [t('1', ['tc-a'])], projects, ['tc-x', 'tc-c'], []).problems).toEqual(['用例 tc-x 不存在', '用例 tc-c 的自动化状态不是 automated']);
    expect(buildRunPlan(cases, [t('1', ['tc-a'], 'Mobile Safari')], [{ name: 'Mobile Safari' }], ['tc-a'], []).problems[0]).toContain('不是合法的配置 ID');
  });

  it('配置矩阵与 grep', () => {
    expect(configurationsOf([{ name: 'm', browserName: 'webkit', viewport: { width: 390, height: 844 }, isMobile: true }], ['m'], { name: 'macos', version: '27.2' })).toEqual([
      { id: 'm', browser: { name: 'webkit' }, os: { name: 'macos', version: '27.2' }, viewport: { width: 390, height: 844 }, device: { name: 'm', category: 'mobile', emulated: true } },
    ]);
    const re = new RegExp(grepForCases(['tc-a', 'tc-b']));
    expect(re.test('正常登录 @tc-a')).toBe(true);
    expect(re.test('其他 @tc-a1')).toBe(false);
    expect(re.test('其他 @tc-a-2')).toBe(false);
  });
});

describe('执行安全与脱敏', () => {
  it('生产环境与不合法地址被拒绝', () => {
    expect(checkTargetEnvironment('local', 'http://127.0.0.1:4173')).toEqual([]);
    expect(checkTargetEnvironment('production', 'http://127.0.0.1')).toHaveLength(1);
    expect(checkTargetEnvironment('sit', 'https://prod.example.com')).toHaveLength(1);
    expect(checkTargetEnvironment('sit', 'https://shop-prd.example.com')).toHaveLength(1);
    expect(checkTargetEnvironment('sit', 'https://product.example.com')).toEqual([]);
    expect(checkTargetEnvironment('sit', 'file:///etc/passwd')).toHaveLength(1);
    expect(checkTargetEnvironment('sit', 'https://u:p@test.example.com')).toHaveLength(1);
  });

  it('日志中的令牌与声明的密钥被替换', () => {
    const text = 'Authorization: Bearer abc.def.ghi\nuser=dora password=Demo-Dora-2026! Cookie: sid=1234\nvalue S3cr3t-Value here';
    const out = redactText(text, ['S3cr3t-Value']);
    for (const raw of ['abc.def.ghi', 'Demo-Dora-2026!', 'sid=1234', 'S3cr3t-Value']) expect(out).not.toContain(raw);
    expect(out).toContain('user=dora');
  });
});

describe('Reporter 事件解析', () => {
  it('合法事件被解析，不完整的最后一行与不合格的事件被丢弃', () => {
    const v = REPORTER_EVENT_VERSION;
    const lines = [
      JSON.stringify({ v, type: 'begin', playwrightVersion: '1.65.2', projects: [{ name: 'chromium', browserName: 'chromium' }], tests: [{ id: 't1', title: 'x', tags: ['@tc-a'], project: 'chromium', file: '/a' }] }),
      JSON.stringify({ v, type: 'testEnd', testId: 't1', result: { ...result(), steps: [{ title: 'x', category: 'expect', steps: [] }] } }),
      JSON.stringify({ v, type: 'testEnd', testId: 't1', result: { status: 'weird' } }),
      JSON.stringify({ v: 99, type: 'end', status: 'passed' }),
      '{"v":1,"type":"end","sta',
    ];
    const r = parseReporterEvents(lines.join('\n'));
    expect(r.events.map((e) => e.type)).toEqual(['begin', 'testEnd']);
    expect(r.rejected).toBe(3);
    const begin = r.events[0];
    expect(begin?.type === 'begin' && begin.tests[0]?.tags).toEqual(['tc-a']);
  });
});
