// 用例与 Playwright 测试的映射和运行计划（spec "用例与脚本映射"，design D4）。纯函数。
import type { RunConfiguration } from '../assets/index.js';
import type { ListedTest, ProjectInfo } from './events.js';

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CASE_TAG = /^tc-[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface CaseCandidate {
  readonly id: string;
  readonly version: number;
  readonly digest: string;
  readonly automated: boolean;
  readonly approved: boolean;
}

export interface PlannedItem {
  readonly caseId: string;
  /** 配置 ID（Playwright 项目名）到 Playwright 测试 ID。 */
  readonly tests: ReadonlyMap<string, string>;
}

export interface RunPlanResult {
  readonly items: readonly PlannedItem[];
  readonly projects: readonly string[];
  readonly problems: readonly string[];
  /** 选中但未批准的用例。 */
  readonly unreviewed: readonly string[];
}

/**
 * 构建计划。所有问题一次性列出，而不是遇到第一个就停止，便于用户一次修正。
 * @param selected  `--case` 指定的用例；为空时选中全部已自动化的用例
 * @param projectFilter  `--project` 指定的项目；为空时使用全部项目
 */
export function buildRunPlan(
  cases: readonly CaseCandidate[],
  listed: readonly ListedTest[],
  allProjects: readonly ProjectInfo[],
  selected: readonly string[],
  projectFilter: readonly string[],
): RunPlanResult {
  const problems: string[] = [];
  const caseById = new Map(cases.map((c) => [c.id, c]));
  const knownProjects = allProjects.map((p) => p.name);
  for (const p of projectFilter) if (!knownProjects.includes(p)) problems.push(`Playwright 配置中没有项目 ${p}`);
  const projects = (projectFilter.length > 0 ? knownProjects.filter((p) => projectFilter.includes(p)) : knownProjects).sort();
  for (const p of projects) if (!SLUG.test(p)) problems.push(`Playwright 项目名 "${p}" 不是合法的配置 ID（只能用小写字母、数字和单个连字符）`);
  if (projects.length === 0) problems.push('没有可用的 Playwright 项目');

  // caseId -> project -> 测试 ID 列表
  const index = new Map<string, Map<string, string[]>>();
  for (const t of listed) {
    if (!projects.includes(t.project)) continue;
    const tags = t.tags.filter((tag) => CASE_TAG.test(tag));
    if (tags.length > 1) {
      problems.push(`测试"${t.title}"（项目 ${t.project}）带有多个用例标签：${tags.join(', ')}`);
      continue;
    }
    const [tag] = tags;
    if (tag === undefined) continue;
    if (!caseById.has(tag)) {
      problems.push(`测试"${t.title}"的标签 @${tag} 指向资产中不存在的用例`);
      continue;
    }
    const byProject = index.get(tag) ?? new Map<string, string[]>();
    byProject.set(t.project, [...(byProject.get(t.project) ?? []), t.id]);
    index.set(tag, byProject);
  }

  let chosen: CaseCandidate[];
  if (selected.length > 0) {
    chosen = [];
    const seen = new Set<string>();
    for (const id of selected) {
      if (seen.has(id)) { problems.push('重复选择用例 ' + id); continue; }
      seen.add(id);
      const c = caseById.get(id);
      if (!c) problems.push(`用例 ${id} 不存在`);
      else if (!c.automated) problems.push(`用例 ${id} 的自动化状态不是 automated`);
      else chosen.push(c);
    }
  } else {
    chosen = cases.filter((c) => c.automated);
  }
  if (chosen.length === 0 && problems.length === 0) problems.push('没有可执行的用例（没有 automation.status 为 automated 的用例）');

  const items: PlannedItem[] = [];
  for (const c of [...chosen].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))) {
    const byProject = index.get(c.id);
    const tests = new Map<string, string>();
    for (const p of projects) {
      const ids = byProject?.get(p) ?? [];
      if (ids.length === 0) problems.push(`用例 ${c.id} 在项目 ${p} 中没有对应的 Playwright 测试（标签 @${c.id}）`);
      else if (ids.length > 1) problems.push(`用例 ${c.id} 在项目 ${p} 中对应 ${ids.length} 个 Playwright 测试，只能有一个`);
      else tests.set(p, ids[0] ?? '');
    }
    items.push({ caseId: c.id, tests });
  }
  return { items, projects, problems, unreviewed: chosen.filter((c) => !c.approved).map((c) => c.id).sort() };
}

/** 由 Playwright 项目推导配置矩阵。操作系统取执行机；isMobile 为真时记录为模拟设备，不得描述为真机。 */
export function configurationsOf(projects: readonly ProjectInfo[], names: readonly string[], os: { name: string; version: string }): RunConfiguration[] {
  return names.map((name) => {
    const p = projects.find((x) => x.name === name);
    const browser = p?.browserName !== undefined && SLUG.test(p.browserName) ? p.browserName : 'chromium';
    return {
      id: name,
      browser: { name: browser },
      os: { name: os.name, version: os.version.slice(0, 200) },
      ...(p?.viewport ? { viewport: p.viewport } : {}),
      ...(p?.isMobile ? { device: { name: name.slice(0, 200), category: 'mobile' as const, emulated: true } } : {}),
    };
  });
}

/** 只选中计划内测试的 grep 表达式；负向前瞻避免 @tc-a 匹配 @tc-a1。 */
export function grepForCases(caseIds: readonly string[]): string {
  return `@(?:${caseIds.join('|')})(?![a-z0-9-])`;
}
