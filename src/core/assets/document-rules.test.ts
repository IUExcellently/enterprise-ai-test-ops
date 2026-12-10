/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- 测试通过修改样例对象构造非法输入 */
import { describe, expect, it } from 'vitest';
import { deriveExecutionStatus } from './status.js';
import { codesOf, entryOf, EXE_FLAKY, loadValidEntries, readDoc, RUN_FILE, validateFile, type Doc } from './__fixtures__/helpers.js';

const entries = loadValidEntries();
function check(path: string, change: (d: Doc) => void) {
  const doc = readDoc(entries, path);
  change(doc);
  return validateFile(entryOf(path, doc));
}
const passed = (n: number) => ({
  number: n,
  status: 'Passed',
  startedAt: '2026-12-05T09:00:00+08:00',
  finishedAt: '2026-12-05T09:00:10+08:00',
  steps: [{ id: 's', title: 't', status: 'Passed', assertions: [{ id: 'a', description: 'd', expected: 'x', actual: 'x', passed: true }] }],
});
const failed = (n: number) => ({
  ...passed(n),
  status: 'Failed',
  steps: [{ id: 's', title: 't', status: 'Failed', assertions: [{ id: 'a', description: 'd', expected: 'x', actual: 'y', passed: false }] }],
});

describe('测试状态语义', () => {
  it('重试后通过记为 Flaky，第 1 次失败尝试的步骤与断言仍保留', () => {
    const doc = readDoc(entries, EXE_FLAKY);
    expect(doc.status).toBe('Flaky');
    expect(doc.attempts[0].status).toBe('Failed');
    expect(doc.attempts[0].steps[1].assertions[0].passed).toBe(false);
    expect(codesOf(validateFile(entryOf(EXE_FLAKY, doc)))).toEqual([]);
  });

  it('重试后通过却写成 Passed', () => {
    const r = check(EXE_FLAKY, (d) => (d.status = 'Passed'));
    expect(r.issues.map((i) => i.message)).toEqual(['最终状态 Passed 与尝试序列推导出的 Flaky 不一致']);
  });

  it('没有尝试却写成 Failed', () => {
    const r = check(EXE_FLAKY, (d) => {
      d.attempts = [];
      d.status = 'Failed';
    });
    expect(codesOf(r)).toEqual(['status-inconsistent']);
  });

  it('没有尝试时可以是 Not Run、Blocked、Skipped（需写明原因）', () => {
    for (const status of ['Not Run', 'Blocked', 'Skipped']) {
      const r = check(EXE_FLAKY, (d) => {
        d.attempts = [];
        d.status = status;
        d.reason = { category: 'environment', message: '测试环境不可用' };
      });
      expect(codesOf(r), status).toEqual([]);
    }
  });

  it('没有断言的通过', () => {
    const r = check(EXE_FLAKY, (d) => {
      d.status = 'Passed';
      d.attempts = [{ ...passed(1), steps: [{ id: 's', title: 't', status: 'Passed' }] }];
    });
    expect(r.issues.map((i) => i.message)).toEqual(['Passed 的尝试必须至少有一条断言，且全部通过']);
  });

  it('Failed 的尝试必须至少有一条未通过的断言', () => {
    const r = check(EXE_FLAKY, (d) => {
      d.status = 'Failed';
      d.attempts = [{ ...passed(1), status: 'Failed' }];
    });
    expect(codesOf(r)).toEqual(['attempt-assertions-inconsistent']);
  });

  it('推导规则：Blocked 之后通过不算 Flaky，Error 之后通过算 Flaky', () => {
    expect(deriveExecutionStatus([{ status: 'Blocked' }, { status: 'Passed' }])).toBe('Passed');
    expect(deriveExecutionStatus([{ status: 'Error' }, { status: 'Passed' }])).toBe('Flaky');
    expect(deriveExecutionStatus([{ status: 'Passed' }, { status: 'Failed' }])).toBe('Failed');
    expect(deriveExecutionStatus([])).toBeUndefined();
  });
});

describe('尝试与步骤', () => {
  it('尝试编号不连续', () => {
    const r = check(EXE_FLAKY, (d) => {
      d.attempts = [failed(1), passed(3)];
    });
    expect(r.issues.map((i) => `${i.code} ${i.pointer}`)).toEqual(['attempt-number-sequence /attempts/1/number']);
  });

  it('同一尝试中的步骤 ID 重复', () => {
    const r = check(EXE_FLAKY, (d) => (d.attempts[1].steps[1].id = 'open'));
    expect(codesOf(r)).toEqual(['duplicate-local-id']);
  });

  it('结束时间早于开始时间', () => {
    const r = check(EXE_FLAKY, (d) => (d.attempts[0].finishedAt = '2026-12-05T08:00:00+08:00'));
    expect(codesOf(r)).toEqual(['time-order']);
  });
});

describe('运行清单与其他文档内规则', () => {
  it('计划引用了矩阵中不存在的配置', () => {
    const r = check(RUN_FILE, (d) => d.plan[0].configurations.push('firefox-desktop'));
    expect(codesOf(r)).toEqual(['run-configuration-unknown']);
  });

  it('配置 ID 重复', () => {
    const r = check(RUN_FILE, (d) => (d.configurations[1].id = 'chromium-desktop'));
    expect(codesOf(r)).toContain('duplicate-local-id');
  });

  it('门禁规则 ID 重复', () => {
    const r = check('quality-gates/gate-release.yaml', (d) => (d.rules[1].id = d.rules[0].id));
    expect(r.issues.map((i) => `${i.code} ${i.pointer}`)).toEqual(['duplicate-local-id /rules/1/id']);
  });

  it('用例步骤 ID 重复', () => {
    const r = check('test-cases/tc-login-001.yaml', (d) => (d.steps[2].id = 'open'));
    expect(codesOf(r)).toEqual(['duplicate-local-id']);
  });

  it('AI 创建者以人类身份批准自己', () => {
    const r = check('test-cases/tc-login-002.yaml', (d) => {
      d.review = { status: 'approved', approval: { by: { type: 'human', id: 'codex' }, at: '2026-12-09T10:00:00Z', scope: 'single' } };
    });
    expect(codesOf(r)).toEqual(['review-self-approval']);
  });

  it('批次批准：同一人以同一批次号批准多个 AI 生成的资产', () => {
    for (const path of ['acceptance-criteria/ac-login-001.yaml', 'acceptance-criteria/ac-login-002.yaml']) {
      const doc = readDoc(entries, path);
      expect(doc.review.approval).toMatchObject({ by: { type: 'human', id: 'bob' }, scope: 'batch', batchId: 'login-batch-1' });
      expect(codesOf(validateFile(entryOf(path, doc)))).toEqual([]);
    }
  });

  it('引用种类不符（单文件模式即可发现）', () => {
    const r = check('test-cases/tc-login-001.yaml', (d) => (d.covers = [{ id: 'req-login' }]));
    expect(r.issues.map((i) => `${i.code} ${i.pointer} ${i.message}`)).toEqual([
      'reference-kind-mismatch /covers/0 此处应引用 AcceptanceCriterion，但 req-login 是 Requirement',
    ]);
  });
});

describe('声明式 API 运行范围与计划摘要', () => {
  const digest = 'sha256:' + 'a'.repeat(64);
  function configure(d: Doc) {
    d.labels = ['declarative-api-plan'];
    d.configurations = [d.configurations[0]];
    d.plan[0].configurations = [d.configurations[0].id];
    d.execution = { engine: { name: 'playwright', version: '1' }, declarativeApi: { planDigest: digest },
      scripts: [{ path: 'approved-plan.json', size: 42, digest }] };
  }
  it('缺少观测摘要时仍允许记录运行事实，不会伪造通过', () => {
    expect(codesOf(check(RUN_FILE, configure))).toEqual([]);
  });
  it.each([
    ['标签缺失', (d: Doc) => { d.labels = []; }],
    ['缺少声明式元数据', (d: Doc) => { delete d.execution.declarativeApi; }],
    ['计划摘要漂移', (d: Doc) => { d.execution.scripts[0].digest = 'sha256:' + 'b'.repeat(64); }],
    ['重复原件', (d: Doc) => { d.execution.scripts.push(d.execution.scripts[0]); }],
    ['空计划文件', (d: Doc) => { d.execution.scripts[0].size = 0; }],
  ] as const)('%s 被拒绝', (_name, mutate) => {
    expect(codesOf(check(RUN_FILE, (d) => { configure(d); mutate(d); }))).toContain('declarative-api-inconsistent');
  });
});

describe('正式 Web 资产范围', () => {
  const digest = (c:string) => 'sha256:' + c.repeat(64);
  function fixture(d:Doc) {
    d.labels = ['declarative-web-plan'];
    d.configurations = [300,600].map(width => ({id:'web-'+width+'x400',browser:{name:'chromium'},viewport:{width,height:400}}));
    d.plan[0].configurations = ['web-300x400','web-600x400'];
    d.execution = {engine:{name:'playwright',version:'1'},declarativeWeb:{planDigest:digest('a'),reviewDigest:digest('b'),executionDigest:digest('c')},
      scripts:[{path:'approved-web-plan.json',size:20,digest:digest('a')}]};
  }
  it('接受完整合成视口范围，不把清单校验当作执行证据',()=>{
    expect(codesOf(check(RUN_FILE,fixture))).toEqual([]);
  });
  it.each([
    ['缺少标签',(d:Doc)=>{d.labels=[];}],
    ['缺少元数据',(d:Doc)=>{delete d.execution.declarativeWeb;}],
    ['不能把保留的正式计划原件降级为普通运行',(d:Doc)=>{d.labels=[];delete d.execution.declarativeWeb;}],
    ['混合其他适配器',(d:Doc)=>{d.execution.declarativeApi={planDigest:digest('a')};}],
    ['域混用',(d:Doc)=>{d.execution.declarativeWeb.executionDigest=digest('b');}],
    ['缺少视口',(d:Doc)=>{delete d.configurations[0].viewport;}],
    ['错误浏览器',(d:Doc)=>{d.configurations[0].browser.name='firefox';}],
    ['视口不对应 ID',(d:Doc)=>{d.configurations[0].viewport.width=500;}],
    ['超范围',(d:Doc)=>{d.configurations[0].viewport.width=2000;d.configurations[0].id=d.plan[0].configurations[0]='web-2000x400';}],
    ['少配项目',(d:Doc)=>{d.plan[0].configurations.pop();}],
    ['计划摘要漂移',(d:Doc)=>{d.execution.scripts[0].digest=digest('f');}],
    ['重复计划原件',(d:Doc)=>{d.execution.scripts.push(d.execution.scripts[0]);}],
    ['空原件',(d:Doc)=>{d.execution.scripts[0].size=0;}],
  ] as const)('%s 应拒绝',(_name,mutate)=>{
    expect(codesOf(check(RUN_FILE,d=>{fixture(d);mutate(d);}))).toContain('declarative-web-inconsistent');
  });
});
