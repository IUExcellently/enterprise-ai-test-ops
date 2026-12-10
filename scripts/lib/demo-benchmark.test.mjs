// @ts-check
import { describe, expect, it } from 'vitest';
import { checkMapping, collectOutcomes, expectedFailuresOf, judgeRound, planRounds } from './demo-benchmark.mjs';

/**
 * 构造一个最小的 Playwright JSON 报告。
 * @param {[string, string, string | undefined][]} tests  [用例 ID, test.status, 最后一次 result.status]
 */
function report(tests) {
  return {
    errors: [],
    suites: [
      {
        title: 'a.spec.mjs',
        suites: [],
        specs: tests.map(([id, status, last]) => ({
          title: id,
          tags: [id],
          tests: [{ status, results: last === undefined ? [] : [{ status: last }] }],
        })),
      },
    ],
  };
}

const CASES = ['tc-a', 'tc-b', 'tc-c'];
const CATALOG = [
  { id: 'kd-01', detectedBy: ['tc-a'] },
  { id: 'kd-02', detectedBy: ['tc-b', 'tc-c'] },
];

describe('基准判定', () => {
  it('全部符合：正常模式全部通过', () => {
    const { outcomes } = collectOutcomes(report([['tc-a', 'expected', 'passed'], ['tc-b', 'expected', 'passed'], ['tc-c', 'expected', 'passed']]));
    const j = judgeRound(CASES, [], outcomes);
    expect(j).toMatchObject({ ok: true, failed: [], missed: [], falsePositives: [], incomplete: [] });
  });

  it('全部符合：缺陷模式只有答案中的用例失败', () => {
    const { outcomes } = collectOutcomes(report([['tc-a', 'unexpected', 'failed'], ['tc-b', 'expected', 'passed'], ['tc-c', 'expected', 'passed']]));
    expect(judgeRound(CASES, expectedFailuresOf(CATALOG, ['kd-01']), outcomes)).toMatchObject({ ok: true, failed: ['tc-a'] });
  });

  it('漏报：答案中的用例通过了', () => {
    const { outcomes } = collectOutcomes(report([['tc-a', 'expected', 'passed'], ['tc-b', 'expected', 'passed'], ['tc-c', 'expected', 'passed']]));
    expect(judgeRound(CASES, ['tc-a'], outcomes)).toMatchObject({ ok: false, missed: ['tc-a'] });
  });

  it('误报：不在答案中的用例失败', () => {
    const { outcomes } = collectOutcomes(report([['tc-a', 'unexpected', 'failed'], ['tc-b', 'unexpected', 'failed'], ['tc-c', 'expected', 'passed']]));
    expect(judgeRound(CASES, ['tc-a'], outcomes)).toMatchObject({ ok: false, falsePositives: ['tc-b'] });
  });

  it('未完成：跳过、超时、中断、没有结果和缺失的测试都使该轮不符，且不计为检出', () => {
    const { outcomes } = collectOutcomes(report([['tc-a', 'unexpected', 'timedOut'], ['tc-b', 'skipped', undefined]]));
    const j = judgeRound(CASES, ['tc-a'], outcomes);
    expect(j.ok).toBe(false);
    expect(j.incomplete).toEqual(['tc-a', 'tc-b', 'tc-c']);
    expect(j.failed).toEqual([]);
    expect(j.missed).toEqual([]);
    const interrupted = collectOutcomes(report([['tc-a', 'unexpected', 'interrupted']]));
    expect(interrupted.outcomes.get('tc-a')).toBe('incomplete');
  });

  it('重试后通过（flaky）按未完成处理', () => {
    const { outcomes } = collectOutcomes(report([['tc-a', 'flaky', 'passed']]));
    expect(outcomes.get('tc-a')).toBe('incomplete');
  });

  it('不在用例清单中的测试使该轮不符', () => {
    const { outcomes } = collectOutcomes(report([['tc-a', 'expected', 'passed'], ['tc-b', 'expected', 'passed'], ['tc-c', 'expected', 'passed'], ['tc-x', 'expected', 'passed']]));
    expect(judgeRound(CASES, [], outcomes)).toMatchObject({ ok: false, unknown: ['tc-x'] });
  });

  it('报告级错误与非对象输入被如实报告', () => {
    expect(collectOutcomes({ errors: [{ message: 'config error' }], suites: [] }).errors).toEqual(['config error']);
    expect(collectOutcomes(null).errors.length).toBe(1);
    expect(collectOutcomes('x').outcomes.size).toBe(0);
  });
});

describe('轮次与映射', () => {
  it('正常模式重复、逐个缺陷、最后回归', () => {
    expect(planRounds(['kd-01', 'kd-02'], 2).map((r) => r.label)).toEqual(['normal#1', 'normal#2', 'kd-01', 'kd-02', 'normal-after']);
    expect(planRounds(['kd-01', 'kd-02'], 1, 'kd-02').map((r) => r.label)).toEqual(['normal#1', 'kd-02', 'normal-after']);
  });

  it('答案取开启缺陷的检测用例并集', () => {
    expect(expectedFailuresOf(CATALOG, ['kd-01', 'kd-02'])).toEqual(['tc-a', 'tc-b', 'tc-c']);
  });

  it('用例与参考测试不对应时列出问题', () => {
    const { outcomes, untagged } = collectOutcomes({
      suites: [{ specs: [{ title: 't1', tags: ['tc-a'], tests: [] }, { title: 't2', tags: [], tests: [] }, { title: 't3', tags: ['tc-z'], tests: [] }] }],
    });
    expect(checkMapping(['tc-a', 'tc-b'], outcomes, untagged)).toEqual([
      '用例 tc-b 没有对应的参考测试',
      '参考测试 tc-z 没有对应的用例',
      '参考测试"t2"没有恰好一个用例标签',
    ]);
  });
});
