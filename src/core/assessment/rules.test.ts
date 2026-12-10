import { expect, it } from 'vitest';
import { type AcceptanceCriterion, type QualityGatePolicy, type Requirement, type TestCase, type TestStatus } from '../assets/index.js';
import { evaluateRules } from './rules.js';
import { renderReport } from './render.js';
import type { Assessment } from './model.js';

const origin = { method: 'manual', createdBy: { type: 'human', id: 'fixture' }, createdAt: '2026-01-01T00:00:00Z' } as const;
const review = {
  status: 'approved',
  approval: { scope: 'single', by: { type: 'human', id: 'fixture' }, at: '2026-01-01T00:00:00Z' },
} as const;
const base = { schemaVersion: 1, version: 1, title: '示例', origin, review } as const;
const req: Requirement = { ...base, kind: 'Requirement', id: 'req-fixture', priority: 'critical' };
const ac: AcceptanceCriterion = { ...base, kind: 'AcceptanceCriterion', id: 'ac-fixture', requirement: { id: req.id }, statement: '可见' };
const tc: TestCase = {
  ...base,
  kind: 'TestCase',
  id: 'tc-fixture',
  testType: 'ui',
  priority: 'critical',
  labels: ['smoke'],
  covers: [{ id: ac.id }],
  steps: [{ id: 'see', action: '查看' }],
};
const policy: QualityGatePolicy = {
  ...base,
  kind: 'QualityGatePolicy',
  id: 'gate-fixture',
  rules: [
    { id: 'cases', type: 'cases-passed', level: 'blocking', params: { priorities: ['critical'], labels: ['smoke'] } },
    { id: 'ac', type: 'requirements-covered', level: 'blocking', params: { priorities: ['critical'] } },
    { id: 'failed', type: 'status-limit', level: 'blocking', params: { status: 'Failed', max: 0 } },
    { id: 'defects', type: 'no-open-defects', level: 'blocking', params: { minSeverity: 'major' } },
    { id: 'evidence', type: 'required-evidence', level: 'blocking', params: { testTypes: ['ui'], evidenceTypes: ['screenshot'] } },
  ],
};
const counts: Record<TestStatus, number> = { Passed: 1, Failed: 0, Error: 0, Blocked: 0, 'Not Run': 0, Skipped: 0, Flaky: 0 };
it('只据匹配的快照和执行求值；缺少可信缺陷台账是未知，不等价于零', () => {
  const facts = {
    rows: [{ caseId: tc.id, status: 'Passed', evidence: [] }] as const,
    cases: new Map([[tc.id, tc]]),
    requirements: new Map([[req.id, req]]),
    criteria: new Map([[ac.id, ac]]),
    counts,
  };
  const checks = evaluateRules(policy, facts);
  expect(checks.map((c) => c.outcome)).toEqual(['pass', 'pass', 'pass', 'unknown', 'fail']);
  expect(
    evaluateRules(policy, {
      ...facts,
      rows: [{ caseId: tc.id, status: 'Failed', evidence: [{ type: 'trace', nature: 'raw' }] }],
      counts: { ...counts, Failed: 1 },
    }).map((c) => c.outcome),
  ).toEqual(['fail', 'fail', 'fail', 'unknown', 'fail']);
  expect(
    evaluateRules(policy, { ...facts, rows: [{ caseId: tc.id, status: 'Passed', evidence: [{ type: 'screenshot', nature: 'raw' }] }] }).at(
      -1,
    )?.outcome,
  ).toBe('pass');
  expect(
    evaluateRules(policy, {
      ...facts,
      rows: [{ caseId: tc.id, status: 'Passed', evidence: [{ type: 'screenshot', nature: 'ai-generated' }] }],
    }).at(-1)?.outcome,
  ).toBe('fail');
  expect(evaluateRules(policy, { ...facts, criteria: new Map() })[1]?.outcome).toBe('fail');
  expect(evaluateRules(policy, { ...facts, requirements: new Map() })[1]?.outcome).toBe('unknown');
});
it('报告不可核验时各格式明确标识，不泄露为可执行标记', () => {
  const invalid: Assessment = {
    reportVersion: 1,
    valid: false,
    businessAcceptance: 'not-assessed',
    gate: { outcome: 'invalid', reasons: ['<bad title="fixture">& more'] },
  };
  for (const f of ['html', 'markdown', 'junit'] as const) {
    const output = renderReport(invalid, f);
    expect(output).not.toContain('<bad');
    expect(output).toContain('&lt;bad');
  }
  expect(JSON.parse(renderReport(invalid, 'json'))).toMatchObject({ valid: false });
});
