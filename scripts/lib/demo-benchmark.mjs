// @ts-check
// 示例应用基准自检的判定逻辑（add-demo-target-app design D7）。纯函数，不启动进程，便于单元测试。
// 判定口径：只有"失败"计为检出；跳过、超时、中断、没有结果都计为"未完成"，使该轮不符，不能算通过也不能算检出。

/** @typedef {'passed' | 'failed' | 'incomplete'} Outcome */
/**
 * @typedef {object} RoundSpec
 * @property {string} label     例如 normal#1、kd-05、normal-after
 * @property {string[]} defects 本轮开启的缺陷 ID
 */
/**
 * @typedef {object} RoundJudgement
 * @property {boolean} ok
 * @property {string[]} failed           实际失败的用例
 * @property {string[]} expectedFailures 答案中应失败的用例
 * @property {string[]} missed           漏报：应失败却没有失败
 * @property {string[]} falsePositives   误报：不应失败却失败
 * @property {string[]} incomplete       未完成：跳过、超时、中断或没有结果
 * @property {string[]} unknown          结果中出现但不在用例清单里的测试
 */

/**
 * 从 Playwright 内置 JSON Reporter 的输出中取出每个用例 ID 的最终结果。
 * 一个用例 ID 对应多条测试（例如多个项目）时，任何一条未完成即为未完成，否则任何一条失败即为失败。
 * @param {unknown} report
 * @returns {{ outcomes: Map<string, Outcome>, errors: string[], untagged: string[] }}
 */
export function collectOutcomes(report) {
  /** @type {Map<string, Outcome>} */
  const outcomes = new Map();
  /** @type {string[]} */
  const untagged = [];
  const r = /** @type {{ suites?: unknown[], errors?: { message?: string }[] }} */ (isObject(report) ? report : {});
  const errors = (r.errors ?? []).map((e) => (isObject(e) && typeof e.message === 'string' ? e.message : '未知错误'));
  if (!isObject(report)) errors.push('JSON 报告不是对象');

  /** @param {unknown} suite */
  const visit = (suite) => {
    if (!isObject(suite)) return;
    const s = /** @type {{ suites?: unknown[], specs?: unknown[] }} */ (suite);
    for (const spec of s.specs ?? []) {
      if (!isObject(spec)) continue;
      const sp = /** @type {{ title?: string, tags?: unknown[], tests?: unknown[] }} */ (spec);
      const ids = (sp.tags ?? []).filter((t) => typeof t === 'string').map((t) => String(t).replace(/^@/, '')).filter((t) => t.startsWith('tc-'));
      if (ids.length !== 1) {
        untagged.push(sp.title ?? '(无标题)');
        continue;
      }
      const id = ids[0] ?? '';
      for (const test of sp.tests ?? []) merge(outcomes, id, testOutcome(test));
      if ((sp.tests ?? []).length === 0) merge(outcomes, id, 'incomplete');
    }
    for (const child of s.suites ?? []) visit(child);
  };
  for (const suite of r.suites ?? []) visit(suite);
  return { outcomes, errors, untagged };
}

/** @param {unknown} test @returns {Outcome} */
function testOutcome(test) {
  if (!isObject(test)) return 'incomplete';
  const t = /** @type {{ status?: string, results?: { status?: string }[] }} */ (test);
  const last = (t.results ?? []).at(-1)?.status;
  // retries 为 0，因此不应出现 flaky；如果出现，说明配置被改动，按未完成处理以暴露问题
  if (t.status === 'expected' && last === 'passed') return 'passed';
  if (t.status === 'unexpected' && last === 'failed') return 'failed';
  return 'incomplete';
}

/** @param {Map<string, Outcome>} map @param {string} id @param {Outcome} value */
function merge(map, id, value) {
  const prev = map.get(id);
  const rank = { passed: 0, failed: 1, incomplete: 2 };
  if (prev === undefined || rank[value] > rank[prev]) map.set(id, value);
}

/**
 * 判定一轮结果。
 * @param {readonly string[]} caseIds          用例清单中的全部用例 ID
 * @param {readonly string[]} expectedFailures  本轮答案中应失败的用例
 * @param {Map<string, Outcome>} outcomes
 * @returns {RoundJudgement}
 */
export function judgeRound(caseIds, expectedFailures, outcomes) {
  const expected = new Set(expectedFailures);
  const failed = caseIds.filter((id) => outcomes.get(id) === 'failed');
  const incomplete = caseIds.filter((id) => outcomes.get(id) === undefined || outcomes.get(id) === 'incomplete');
  const missed = [...expected].filter((id) => outcomes.get(id) !== 'failed' && !incomplete.includes(id)).sort();
  const falsePositives = failed.filter((id) => !expected.has(id));
  const unknown = [...outcomes.keys()].filter((id) => !caseIds.includes(id)).sort();
  return {
    ok: missed.length === 0 && falsePositives.length === 0 && incomplete.length === 0 && unknown.length === 0,
    failed,
    expectedFailures: [...expected].sort(),
    missed,
    falsePositives,
    incomplete,
    unknown,
  };
}

/**
 * 基准轮次：正常模式 repeat 次 → 每个缺陷一轮 → 正常模式一轮（缺陷关闭后的回归）。
 * @param {readonly string[]} defectIds
 * @param {number} repeat
 * @param {string} [only] 只跑一个缺陷（调试用，不是完整基准）
 * @returns {RoundSpec[]}
 */
export function planRounds(defectIds, repeat, only) {
  const selected = only === undefined ? defectIds : defectIds.filter((id) => id === only);
  return [
    ...Array.from({ length: repeat }, (_v, i) => ({ label: `normal#${i + 1}`, defects: [] })),
    ...selected.map((id) => ({ label: id, defects: [id] })),
    { label: 'normal-after', defects: [] },
  ];
}

/**
 * 本轮答案：开启的缺陷各自的检测用例之并集。
 * @param {readonly { id: string, detectedBy: readonly string[] }[]} catalog
 * @param {readonly string[]} defects
 */
export function expectedFailuresOf(catalog, defects) {
  return [...new Set(catalog.filter((d) => defects.includes(d.id)).flatMap((d) => d.detectedBy))].sort();
}

/**
 * 检查参考测试与用例清单一一对应。
 * @param {readonly string[]} caseIds
 * @param {Map<string, Outcome>} listed  `--list` 的结果（只用到键）
 * @param {readonly string[]} untagged
 */
export function checkMapping(caseIds, listed, untagged) {
  /** @type {string[]} */
  const problems = [];
  for (const id of caseIds) if (!listed.has(id)) problems.push(`用例 ${id} 没有对应的参考测试`);
  for (const id of listed.keys()) if (!caseIds.includes(id)) problems.push(`参考测试 ${id} 没有对应的用例`);
  for (const title of untagged) problems.push(`参考测试"${title}"没有恰好一个用例标签`);
  return problems;
}

/** @param {unknown} v @returns {v is Record<string, unknown>} */
function isObject(v) {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
