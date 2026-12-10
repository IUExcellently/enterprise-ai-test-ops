/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return -- 测试通过修改样例对象构造非法输入，字段访问不需要类型约束 */
import { describe, expect, it } from 'vitest';
import {
  codesOf,
  DEFECT,
  entryOf,
  EVIDENCE,
  EXE_FLAKY,
  loadValidEntries,
  readDoc,
  RUN_FILE,
  validateFile,
  type Doc,
} from './__fixtures__/helpers.js';
import type { ValidationReport } from './validate.js';

const entries = loadValidEntries();
/** 取样例文档，修改后按单文件模式校验。 */
function check(path: string, change: (d: Doc) => void): ValidationReport {
  const doc = readDoc(entries, path);
  change(doc);
  return validateFile(entryOf(path, doc));
}
const messages = (r: ValidationReport) => r.issues.map((i) => `${i.code} ${i.pointer ?? ''} ${i.message}`);
const TC = 'test-cases/tc-login-001.yaml';

describe('Schema：合法样例', () => {
  it('每个样例文件单独校验都通过 Schema', () => {
    for (const e of entries) {
      const r = validateFile(e);
      expect(codesOf(r), e.path).toEqual([]);
    }
  });
});

describe('Schema：资产文档种类与公共字段', () => {
  it('未知种类', () => {
    const r = check(TC, (d) => (d.kind = 'TestPlan'));
    expect(codesOf(r)).toEqual(['kind-unsupported']);
  });
  it('不支持的格式版本', () => {
    const r = check(TC, (d) => (d.schemaVersion = 2));
    expect(codesOf(r)).toEqual(['schema-version-unsupported']);
  });
  it('未定义的字段', () => {
    const r = check(TC, (d) => (d.owner = 'x'));
    expect(messages(r)).toEqual([expect.stringContaining('不允许的字段 "owner"')]);
  });
  it('文档不是对象', () => {
    const r = validateFile(entryOf('a.json', [1, 2]));
    expect(codesOf(r)).toEqual(['schema-violation']);
  });
});

describe('Schema：严格校验', () => {
  it('字符串形式的数字不做类型转换', () => {
    const r = check(TC, (d) => (d.version = '1'));
    expect(messages(r)).toEqual([expect.stringMatching(/^schema-violation \/version 类型必须是 integer/)]);
  });
  it('时间缺少时区', () => {
    const r = check(TC, (d) => (d.origin.createdAt = '2026-12-09T10:00:00'));
    expect(messages(r)).toEqual([expect.stringMatching(/\/origin\/createdAt 必须是带时区/)]);
  });
  it('不存在的日期', () => {
    const r = check(TC, (d) => (d.origin.createdAt = '2026-13-40T10:00:00Z'));
    expect(codesOf(r)).toEqual(['schema-violation']);
  });
  it('非法 URI', () => {
    const r = check(RUN_FILE, (d) => (d.environment.baseUrl = 'not a uri'));
    expect(messages(r)).toEqual([expect.stringMatching(/baseUrl 必须是合法的 URI/)]);
  });
  it('报告全部错误而不是只报告第一个', () => {
    const r = check(TC, (d) => {
      d.version = 0;
      d.priority = 'urgent';
      delete d.title;
    });
    expect(r.issues.map((i) => i.pointer).sort()).toEqual(['/priority', '/title', '/version']);
  });
  it('不填充默认值、不删除字段：校验后的文档与输入一致', () => {
    const doc = readDoc(entries, TC);
    const before = JSON.stringify(doc);
    validateFile(entryOf(TC, doc));
    expect(JSON.stringify(doc)).toBe(before);
  });
});

describe('Schema：资产 ID 规则', () => {
  it('大写字母', () => {
    const r = check('requirements/req-login.yaml', (d) => (d.id = 'req-Login'));
    expect(messages(r)).toEqual([expect.stringMatching(/^schema-violation \/id 格式不符合要求/)]);
  });
  it('前缀与种类不符', () => {
    const r = check(TC, (d) => (d.id = 'req-login'));
    expect(r.issues.map((i) => i.pointer)).toEqual(['/id']);
  });
  it('连续连字符、结尾连字符与超长 ID', () => {
    for (const id of ['tc--a', 'tc-a-', `tc-${'a'.repeat(62)}`]) {
      const r = check(TC, (d) => (d.id = id));
      expect(r.ok, id).toBe(false);
    }
  });
  it('生成式 ID 必须是 26 位 ULID', () => {
    const r = check(RUN_FILE, (d) => (d.id = 'run-login-smoke'));
    expect(r.issues.map((i) => i.pointer)).toContain('/id');
  });
});

describe('Schema：结构化引用', () => {
  it('执行记录缺少用例版本与摘要', () => {
    const r = check(EXE_FLAKY, (d) => (d.testCase = { id: 'tc-login-001' }));
    expect(r.issues.map((i) => i.message).sort()).toEqual(['缺少必填字段 "digest"', '缺少必填字段 "version"']);
  });
  it('引用对象不允许其他字段（不能指向其他项目）', () => {
    const r = check('acceptance-criteria/ac-login-001.yaml', (d) => (d.requirement = { id: 'req-login', project: 'other' }));
    expect(messages(r)).toEqual([expect.stringContaining('不允许的字段 "project"')]);
  });
});

describe('Schema：来源与审核', () => {
  it('批准状态缺少批准记录', () => {
    const r = check(TC, (d) => (d.review = { status: 'approved' }));
    expect(messages(r)).toEqual([expect.stringContaining('缺少必填字段 "approval"')]);
  });
  it('AI 批准', () => {
    const r = check('acceptance-criteria/ac-login-001.yaml', (d) => (d.review.approval.by = { type: 'ai', id: 'claude-code' }));
    expect(messages(r)).toEqual([expect.stringMatching(/\/review\/approval\/by\/type 取值必须是 "human"/)]);
  });
  it('草稿状态不能带批准记录', () => {
    const r = check('acceptance-criteria/ac-login-001.yaml', (d) => (d.review.status = 'draft'));
    expect(codesOf(r)).toEqual(['schema-violation']);
  });
  it('批次批准必须有批次号', () => {
    const r = check('acceptance-criteria/ac-login-001.yaml', (d) => delete d.review.approval.batchId);
    expect(messages(r)).toEqual([expect.stringContaining('缺少必填字段 "batchId"')]);
  });
});

describe('Schema：事实记录与缺陷', () => {
  it('执行记录带审核字段', () => {
    const r = check(EXE_FLAKY, (d) => (d.review = { status: 'approved' }));
    expect(messages(r)).toEqual([expect.stringContaining('不允许的字段 "review"')]);
  });
  it('重复缺陷未指明对象', () => {
    const r = check(DEFECT, (d) => (d.status = 'duplicate'));
    expect(messages(r)).toEqual([expect.stringContaining('缺少必填字段 "duplicateOf"')]);
  });
  it('已验证的缺陷必须指明复测执行', () => {
    const r = check(DEFECT, (d) => (d.status = 'verified'));
    expect(messages(r)).toEqual([expect.stringContaining('缺少必填字段 "verification"')]);
  });
  it('AI 确认根因', () => {
    const r = check(DEFECT, (d) => (d.analysis[0].confirmed = true));
    expect(messages(r)).toEqual([expect.stringMatching(/\/analysis\/0\/by\/type 取值必须是 "human"/)]);
  });
  it('人类可以确认分析', () => {
    const r = check(DEFECT, (d) => (d.analysis[0] = { ...d.analysis[0], by: { type: 'human', id: 'dave' }, confirmed: true }));
    expect(codesOf(r)).toEqual([]);
  });
  it('跳过没有原因', () => {
    const r = check(EXE_FLAKY, (d) => {
      d.status = 'Skipped';
      d.attempts = [];
    });
    expect(messages(r)).toEqual([expect.stringContaining('缺少必填字段 "reason"')]);
  });
  it('Error 的尝试必须有错误描述', () => {
    const r = check(EXE_FLAKY, (d) => (d.attempts[0].status = 'Error'));
    expect(messages(r)).toContainEqual(expect.stringContaining('缺少必填字段 "error"'));
  });
  it('正式运行未固定门禁策略', () => {
    const r = check(RUN_FILE, (d) => delete d.baseline.qualityGatePolicy);
    expect(messages(r)).toEqual([expect.stringContaining('缺少必填字段 "qualityGatePolicy"')]);
  });
  it('记录执行信息：带 execution 与不带都合法，字段受约束', () => {
    const execution = {
      engine: { name: 'playwright', version: '1.65.2' },
      scripts: [
        { path: 'tests/login.spec.ts', digest: `sha256:${'a'.repeat(64)}`, size: 120 },
        { path: 'tests/users.spec.ts', digest: `sha256:${'b'.repeat(64)}`, size: 300 },
      ],
      retries: 1,
      timeoutMs: 1800000,
    };
    expect(codesOf(check(RUN_FILE, (d) => (d.execution = execution)))).toEqual([]);
    expect(codesOf(check(RUN_FILE, (d) => delete d.execution))).toEqual([]);
    expect(codesOf(check(RUN_FILE, (d) => (d.execution = { ...execution, scripts: [{ path: '../x.ts', digest: 'x', size: 1 }] })))).toContain(
      'schema-violation',
    );
  });
  it('已完成的运行必须有结束时间，中止的运行必须有原因', () => {
    expect(codesOf(check(RUN_FILE, (d) => delete d.finishedAt))).toEqual(['schema-violation']);
    const r = check(RUN_FILE, (d) => (d.state = 'aborted'));
    expect(messages(r)).toEqual([expect.stringContaining('缺少必填字段 "abortReason"')]);
  });
});

describe('Schema：证据元数据', () => {
  for (const path of ['artifacts/../../etc/passwd', '/tmp/a.png', 'artifacts\\a.png', 'artifacts/.hidden', 'C:/a.png', 'other/a.png']) {
    it(`非法文件位置 ${path}`, () => {
      const r = check(EVIDENCE, (d) => (d.location.path = path));
      expect(r.issues.map((i) => i.pointer)).toEqual(['/location/path']);
    });
  }
  it('指定步骤却未指定尝试', () => {
    const r = check(EVIDENCE, (d) => delete d.attempt);
    expect(messages(r)).toEqual([expect.stringContaining('填写 "step" 时必须同时填写 "attempt"')]);
  });
  it('公开的未脱敏证据', () => {
    const r = check(EVIDENCE, (d) => {
      d.classification = 'public';
      d.redaction = { status: 'unredacted' };
    });
    expect(r.issues.map((i) => i.pointer)).toEqual(['/redaction/status']);
  });
  it('AI 生成的内容以 nature 标注，与原始证据区分', () => {
    expect(codesOf(check(EVIDENCE, (d) => (d.nature = 'ai-generated')))).toEqual([]);
    expect(codesOf(check(EVIDENCE, (d) => (d.nature = 'guess')))).toEqual(['schema-violation']);
  });
});

describe('Schema：质量门禁策略结构', () => {
  const GATE = 'quality-gates/gate-release.yaml';
  it('未知规则类型', () => {
    const r = check(GATE, (d) => d.rules.push({ id: 'rate', type: 'pass-rate', level: 'blocking', params: { min: 0.9 } }));
    expect(r.issues.map((i) => i.pointer)).toEqual(['/rules/6/type']);
  });
  it('规则参数不符合该类型', () => {
    const r = check(GATE, (d) => (d.rules[2].params = { status: 'Passed', max: 0 }));
    expect(r.issues.map((i) => i.pointer)).toEqual(['/rules/2/params/status']);
  });
  it('未知的规则参数', () => {
    const r = check(GATE, (d) => (d.rules[0].params.threshold = 1));
    expect(messages(r)).toEqual([expect.stringContaining('不允许的字段 "threshold"')]);
  });
});
