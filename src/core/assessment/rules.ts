// 规则只接受已校验的快照，不查询当前项目资产，不执行策略中提供的文本。
import type {
  AcceptanceCriterion,
  Evidence, EvidenceType,
  QualityGatePolicy,
  Requirement,
  RunDefectLedger,
  TestCase,
  TestStatus,
} from '../assets/index.js';
export interface Check {
  id: string;
  level: 'blocking' | 'warning';
  outcome: 'pass' | 'fail' | 'unknown';
  actual: number | string;
  expected: number | string;
  reason: string;
}
interface Facts {
  rows: readonly { caseId: string; status: TestStatus; evidence: readonly { type: EvidenceType; nature: Evidence['nature'] }[] }[];
  cases: ReadonlyMap<string, TestCase>;
  criteria: ReadonlyMap<string, AcceptanceCriterion>;
  requirements: ReadonlyMap<string, Requirement>;
  ledger?: RunDefectLedger;
  counts: Readonly<Record<TestStatus, number>>;
}
export function evaluateRules(policy: QualityGatePolicy, f: Facts): Check[] {
  const passedCases = new Set(f.rows.filter((r) => r.status === 'Passed').map((r) => r.caseId));
  const covered = new Set([...passedCases].flatMap((id) => (f.cases.get(id)?.covers ?? []).map((ref) => ref.id)));
  const approvedByReq = new Map<string, AcceptanceCriterion[]>();
  for (const ac of f.criteria.values()) {
    const a = approvedByReq.get(ac.requirement.id) ?? [];
    a.push(ac);
    approvedByReq.set(ac.requirement.id, a);
  }
  return policy.rules.map((rule) => {
    const test = (ok: boolean, actual: number | string, expected: number | string, reason: string): Check => ({
      id: rule.id,
      level: rule.level,
      outcome: ok ? 'pass' : 'fail',
      actual,
      expected,
      reason,
    });
    const unknown = (reason: string): Check => ({
      id: rule.id,
      level: rule.level,
      outcome: 'unknown',
      actual: 'unknown',
      expected: 'verifiable',
      reason,
    });
    switch (rule.type) {
      case 'cases-passed': {
        const { priorities, labels } = rule.params;
        const chosen = new Set(
          [...f.cases.values()]
            .filter((c) => (!priorities || priorities.includes(c.priority)) && (!labels || labels.every((l) => c.labels?.includes(l))))
            .map((c) => c.id),
        );
        if (!chosen.size) return unknown('策略没有匹配到用例，不能据此证明通过');
        const failures = f.rows.filter((r) => chosen.has(r.caseId) && r.status !== 'Passed').length;
        return test(!failures, failures, 0, '匹配用例在每个计划配置都必须通过');
      }
      case 'requirements-covered': {
        const priorities = rule.params.priorities;
        const req = [...f.requirements.values()].filter((r) => !priorities || priorities.includes(r.priority));
        if (!req.length) return unknown('策略没有匹配到固定需求');
        const gaps = req.filter((r) => {
          const ac = approvedByReq.get(r.id) ?? [];
          return !ac.length || ac.some((a) => a.review.status !== 'approved' || !covered.has(a.id));
        }).length;
        return test(!gaps, gaps, 0, '每项需求均有获批且得到通过记录覆盖的验收标准');
      }
      case 'status-limit': {
        const n = f.counts[rule.params.status];
        return test(n <= rule.params.max, n, rule.params.max, rule.params.status + ' 数量不得超过上限');
      }
      case 'no-open-defects': {
        if (!f.ledger) return unknown('运行清单未固定完整缺陷台账，不能把未知当作零缺陷');
        const rank = { critical: 3, major: 2, minor: 1, trivial: 0 };
        const open = f.ledger.defects.filter(
          (d) => !['closed', 'rejected', 'duplicate'].includes(d.status) && rank[d.severity] >= rank[rule.params.minSeverity],
        );
        return test(!open.length, open.length, 0, '已审核台账中尚未关闭且严重程度不低于 ' + rule.params.minSeverity + ' 的缺陷数');
      }
      case 'required-evidence': {
        const { statuses, testTypes, evidenceTypes } = rule.params;
        const missing = f.rows.filter((row) => {
          const c = f.cases.get(row.caseId);
          return (
            c &&
            testTypes.includes(c.testType) &&
            (!statuses || statuses.includes(row.status)) &&
            evidenceTypes.some((t) => !row.evidence.some((e) => e.type === t && e.nature !== 'ai-generated'))
          );
        }).length;
        return test(!missing, missing, 0, '匹配执行必须具备每种必需证据');
      }
    }
  });
}
