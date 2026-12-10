/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- 测试通过修改样例对象构造非法输入 */
import { describe, expect, it } from 'vitest';
import { validateAssets } from './validate.js';
import {
  codesOf,
  DEFECT,
  digestOf,
  entryOf,
  EVIDENCE,
  EXE_FLAKY,
  EXE_PASSED,
  loadValidEntries,
  mutate,
  readDoc,
  RUN_DIR,
  RUN_FILE,
  validateCollection,
  validateFile,
} from './__fixtures__/helpers.js';

const base = loadValidEntries();
const without = (...paths: string[]) => base.filter((e) => !paths.includes(e.path));
const describeIssues = (entries: Parameters<typeof validateCollection>[0], severity: 'error' | 'warning' = 'error') =>
  validateCollection(entries)
    .issues.filter((i) => i.severity === severity)
    .map((i) => `${i.code} ${i.file} ${i.pointer ?? ''}`.trim());

describe('集合：合法样例', () => {
  it('合法目录全部通过，外部链接计为未校验', () => {
    const r = validateCollection(base);
    expect(r.ok).toBe(true);
    expect(codesOf(r)).toEqual([]);
    expect(codesOf(r, 'warning')).toEqual([]);
    expect(r.references).toEqual({ checked: true, total: 22, resolved: 22, unresolved: 0, notChecked: 0, external: 2 });
    // 内存中的集合没有文件访问能力，证据文件以 info 声明未检查（文件系统层的检查见 fs-asset-source 的测试）
    expect(codesOf(r, 'info')).toEqual(['external-link-not-checked', 'external-link-not-checked', 'evidence-file-not-checked']);
  });

  it('多浏览器独立执行：同一用例在两个配置下有两条可区分的执行记录', () => {
    const a = readDoc(base, EXE_FLAKY);
    const b = readDoc(base, EXE_PASSED);
    expect(a.testCase.id).toBe(b.testCase.id);
    expect([a.configuration, b.configuration].sort()).toEqual(['chromium-desktop', 'webkit-iphone']);
    expect([a.status, b.status].sort()).toEqual(['Flaky', 'Passed']);
  });

  it('结果与输入顺序无关', () => {
    const forward = JSON.stringify(validateCollection(base));
    const backward = JSON.stringify(validateCollection([...base].reverse()));
    expect(backward).toBe(forward);
  });

  it('验收标准只引用需求 ID 时解析为最新版本', () => {
    const req2 = { ...readDoc(base, 'requirements/req-login.yaml'), version: 2, title: '第二版' };
    const r = validateCollection([...base, entryOf('history/req-login@2.yaml', req2)]);
    // 第 2 版存在后，只写 id 的引用解析为最新版；固定了第 1 版的引用仍然解析到第 1 版
    expect(codesOf(r)).toEqual([]);
  });

  it('自定义目录：按 kind 识别资产，不依赖目录名', () => {
    const tc = readDoc(base, 'test-cases/tc-login-002.yaml');
    const entries = [...without('test-cases/tc-login-002.yaml'), entryOf('my-cases/tc-login-002.yaml', tc)];
    const r = validateCollection(entries);
    expect(r.ok).toBe(true);
    expect(r.summary.byKind.TestCase).toBe(4);
  });
});

describe('集合：重复与版本', () => {
  it('同一版本的副本（运行快照）不报错', () => {
    expect(base.some((e) => e.path === `${RUN_DIR}/snapshot/tc-login-001@1.yaml`)).toBe(true);
    expect(base.some((e) => e.path === 'history/tc-login-001@1.yaml')).toBe(true);
    expect(codesOf(validateCollection(base))).toEqual([]);
  });

  it('改了内容没有加版本', () => {
    const entries = mutate(base, `${RUN_DIR}/snapshot/tc-login-001@1.yaml`, (d) => (d.title = '被改动的标题'));
    expect(describeIssues(entries)).toContain('version-conflict runs/run-01jf3k8z9q4w7m2n5p6r8t0v1x/snapshot/tc-login-001@1.yaml /version');
  });

  it('同一 ID 被不同种类使用', () => {
    const run = readDoc(base, RUN_FILE);
    const exe = { ...readDoc(base, EXE_PASSED), id: 'exe-01jf3k8zab4w7m2n5p6r8t0v1b' };
    const r = validateCollection([...base, entryOf('copy/exe-01jf3k8zab4w7m2n5p6r8t0v1b.json', exe), entryOf('copy/run.json', run)]);
    expect(codesOf(r).filter((c) => c === 'duplicate-id')).toHaveLength(2);
  });
});

describe('集合：引用完整性', () => {
  it('悬空引用', () => {
    const entries = mutate(base, 'test-cases/tc-login-002.yaml', (d) => d.covers.push({ id: 'ac-login-999' }));
    expect(describeIssues(entries)).toEqual(['reference-dangling test-cases/tc-login-002.yaml /covers/1']);
  });

  it('用例升级后没有快照：引用的版本不存在', () => {
    const entries = without('history/tc-login-001@1.yaml', `${RUN_DIR}/snapshot/tc-login-001@1.yaml`);
    const issues = describeIssues(entries);
    expect(issues.filter((i) => i.startsWith('reference-version-missing'))).toHaveLength(4);
    expect(issues).toContain('reference-version-missing runs/run-01jf3k8z9q4w7m2n5p6r8t0v1x/run-01jf3k8z9q4w7m2n5p6r8t0v1x.json /plan/0/testCase');
  });

  it('用例升级后有快照：历史运行仍可解析', () => {
    const entries = without('history/tc-login-001@1.yaml');
    expect(codesOf(validateCollection(entries))).toEqual([]);
  });

  it('历史内容被改动：摘要不一致', () => {
    const changed = (d: Record<string, unknown>) => (d['title'] = '悄悄改了历史');
    let entries = mutate(base, 'history/tc-login-001@1.yaml', changed);
    entries = mutate(entries, `${RUN_DIR}/snapshot/tc-login-001@1.yaml`, changed);
    const issues = describeIssues(entries);
    expect(issues.filter((i) => i.startsWith('reference-digest-mismatch'))).toHaveLength(3);
  });

  it('引用种类不符', () => {
    const entries = mutate(base, 'test-cases/tc-login-002.yaml', (d) => (d.covers = [{ id: 'req-login' }]));
    expect(describeIssues(entries)).toEqual(['reference-kind-mismatch test-cases/tc-login-002.yaml /covers/0']);
  });

  it('需求循环（含自引用）', () => {
    let entries = mutate(base, 'requirements/req-login.yaml', (d) => (d.parent = { id: 'req-login-lockout' }));
    const r = validateCollection(entries);
    const cycle = r.issues.find((i) => i.code === 'reference-cycle');
    expect(cycle?.message).toBe('存在循环引用：req-login -> req-login-lockout -> req-login');
    expect(codesOf(r).filter((c) => c === 'reference-cycle')).toHaveLength(1);
    entries = mutate(base, 'requirements/req-login.yaml', (d) => (d.parent = { id: 'req-login' }));
    expect(validateCollection(entries).issues.find((i) => i.code === 'reference-cycle')?.message).toBe('存在循环引用：req-login -> req-login');
  });

  it('缺陷重复关系的循环', () => {
    const entries = mutate(base, DEFECT, (d) => {
      d.status = 'duplicate';
      d.duplicateOf = { id: d.id };
    });
    expect(codesOf(validateCollection(entries))).toEqual(['reference-cycle']);
  });

  it('证据跨运行', () => {
    const otherRun = { ...readDoc(base, RUN_FILE), id: 'run-01jf3k8z9q4w7m2n5p6r8t0v2x' };
    let entries = [...base, entryOf('runs/other/run-01jf3k8z9q4w7m2n5p6r8t0v2x.json', otherRun)];
    entries = mutate(entries, EVIDENCE, (d) => (d.run = { id: otherRun.id }));
    expect(describeIssues(entries)).toEqual([`reference-inconsistent ${EVIDENCE} /execution`]);
  });

  it('证据引用的尝试、步骤或断言不存在', () => {
    expect(describeIssues(mutate(base, EVIDENCE, (d) => (d.attempt = 3)))).toEqual([`reference-inconsistent ${EVIDENCE} /attempt`]);
    expect(describeIssues(mutate(base, EVIDENCE, (d) => (d.step = 'logout')))).toEqual([`reference-inconsistent ${EVIDENCE} /step`]);
    expect(describeIssues(mutate(base, EVIDENCE, (d) => (d.assertion = 'a9')))).toEqual([`reference-inconsistent ${EVIDENCE} /assertion`]);
  });

  it('缺陷关联的执行不属于所写的运行', () => {
    const otherRun = { ...readDoc(base, RUN_FILE), id: 'run-01jf3k8z9q4w7m2n5p6r8t0v2x' };
    let entries = [...base, entryOf('runs/other/run-01jf3k8z9q4w7m2n5p6r8t0v2x.json', otherRun)];
    entries = mutate(entries, DEFECT, (d) => (d.foundIn[0].run = { id: otherRun.id }));
    expect(describeIssues(entries)).toEqual([`reference-inconsistent ${DEFECT} /foundIn/0`]);
  });

  it('不同项目', () => {
    // 选用没有被运行固定引用的文档，避免改动内容同时触发摘要不一致
    let entries = mutate(base, 'requirements/req-login-lockout.yaml', (d) => (d.project = 'shop'));
    entries = mutate(entries, 'test-cases/tc-login-002.yaml', (d) => (d.project = 'bank'));
    expect(codesOf(validateCollection(entries))).toEqual(['project-mismatch', 'project-mismatch']);
    const same = mutate(base, 'requirements/req-login-lockout.yaml', (d) => (d.project = 'shop'));
    expect(codesOf(validateCollection(same))).toEqual([]);
  });
});

describe('集合：运行一致性', () => {
  it('计划外执行：用例版本不在计划中', () => {
    const tc2 = readDoc(base, 'test-cases/tc-login-002.yaml');
    const entries = mutate(base, EXE_PASSED, (d) => (d.testCase = { id: 'tc-login-002', version: 1, digest: digestOf(tc2) }));
    expect(describeIssues(entries)).toEqual([`execution-not-planned ${EXE_PASSED} /testCase`]);
  });

  it('计划外执行：配置不在计划中', () => {
    let entries = mutate(base, RUN_FILE, (d) => d.configurations.push({ id: 'firefox-desktop', browser: { name: 'firefox' } }));
    entries = mutate(entries, EXE_PASSED, (d) => (d.configuration = 'firefox-desktop'));
    const issues = describeIssues(entries);
    expect(issues).toContain(`execution-not-planned ${EXE_PASSED} /configuration`);
  });

  it('同一运行中同一用例与配置有多条执行记录', () => {
    const dup = { ...readDoc(base, EXE_PASSED), id: 'exe-01jf3k8zab4w7m2n5p6r8t0v9z' };
    const entries = [...base, entryOf(`${RUN_DIR}/executions/exe-01jf3k8zab4w7m2n5p6r8t0v9z.json`, dup)];
    expect(codesOf(validateCollection(entries))).toEqual(['execution-duplicate']);
  });

  it('计划项缺少执行记录：警告并说明按 Not Run 统计', () => {
    const r = validateCollection(without(EXE_PASSED));
    expect(r.ok).toBe(true);
    const warning = r.issues.find((i) => i.code === 'execution-missing');
    expect(warning?.severity).toBe('warning');
    expect(warning?.message).toContain('webkit-iphone');
    expect(warning?.message).toContain('按 Not Run 计');
  });

  it('运行中的计划项暂缺执行记录不报警', () => {
    const entries = mutate(without(EXE_PASSED), RUN_FILE, (d) => {
      d.state = 'running';
      delete d.finishedAt;
    });
    expect(codesOf(validateCollection(entries), 'warning')).toEqual([]);
  });

  it('正式运行使用草稿用例：警告不能作为正式通过依据', () => {
    const tc2 = readDoc(base, 'test-cases/tc-login-002.yaml');
    const entries = mutate(base, RUN_FILE, (d) => d.plan.push({ testCase: { id: 'tc-login-002', version: 1, digest: digestOf(tc2) }, configurations: ['chromium-desktop'] }));
    const r = validateCollection(entries);
    const w = r.issues.filter((i) => i.code === 'formal-run-unapproved-basis');
    expect(w).toHaveLength(1);
    expect(w[0]?.message).toContain('不能作为正式通过依据');
  });

  it('快照为草稿、当前文件已批准：仍按运行自己的快照报告警告', () => {
    const snap = `${RUN_DIR}/snapshot/tc-login-001@1.yaml`;
    const entries = mutate(base, snap, (d) => {
      d.review = { status: 'in-review' };
    });
    // 历史副本 history/tc-login-001@1.yaml 仍为已批准，旧规则下不会报警
    const w = validateCollection(entries).issues.filter((i) => i.code === 'formal-run-unapproved-basis');
    expect(w).toHaveLength(1);
    expect(w[0]?.message).toContain('tc-login-001');
  });

  it('快照已批准时，当前文件改为草稿不影响历史运行', () => {
    const entries = mutate(base, 'history/tc-login-001@1.yaml', (d) => {
      d.review = { status: 'draft' };
    });
    expect(validateCollection(entries).issues.filter((i) => i.code === 'formal-run-unapproved-basis')).toEqual([]);
  });

  it('探索运行可以使用草稿用例', () => {
    const tc2 = readDoc(base, 'test-cases/tc-login-002.yaml');
    const entries = mutate(base, RUN_FILE, (d) => {
      d.purpose = 'exploratory';
      d.plan.push({ testCase: { id: 'tc-login-002', version: 1, digest: digestOf(tc2) }, configurations: ['chromium-desktop'] });
    });
    expect(codesOf(validateCollection(entries), 'warning')).toEqual(['execution-missing']);
  });

  it('当前文件被弃用但运行快照记录为已批准时不报警', () => {
    const entries = mutate(base, 'history/tc-login-001@1.yaml', (d) => (d.review.status = 'deprecated'));
    expect(codesOf(validateCollection(entries), 'warning')).toEqual([]);
  });
});

describe('单文件与集合模式', () => {
  it('单文件中的引用不检查，并给出未检查数量', () => {
    const tc = readDoc(base, 'test-cases/tc-login-002.yaml');
    tc.covers = [{ id: 'ac-login-001' }, { id: 'ac-login-002' }, { id: 'ac-login-404' }];
    const r = validateFile(entryOf('tc-login-002.yaml', tc));
    expect(r.ok).toBe(true);
    expect(r.references).toEqual({ checked: false, total: 3, resolved: 0, unresolved: 0, notChecked: 3, external: 0 });
  });

  it('目录中的悬空引用', () => {
    const tc = readDoc(base, 'test-cases/tc-login-002.yaml');
    tc.covers = [{ id: 'ac-login-404' }];
    const r = validateAssets({ mode: 'collection', entries: [entryOf('tc-login-002.yaml', tc)], issues: [], files: 1 });
    expect(codesOf(r)).toEqual(['reference-dangling']);
  });

  it('文件名与 ID 不符只报警告', () => {
    const tc = readDoc(base, 'test-cases/tc-login-002.yaml');
    const r = validateFile(entryOf('login.yaml', tc));
    expect(r.ok).toBe(true);
    expect(r.issues.map((i) => `${i.severity} ${i.code}`)).toEqual(['warning file-name-mismatch']);
  });
});
