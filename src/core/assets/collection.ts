import type { AssetDocument, Defect, Evidence, ExecutionRecord, Requirement, TestRun } from './generated/types.js';
import { compareText, issue, pointerOf, type Issue } from './issues.js';
import { KIND_INFO, kindOfId, type AssetKind } from './kinds.js';
import { listReferences } from './references.js';

/** 通过了解析与 Schema 校验的文档。 */
export interface ValidDocument {
  readonly file: string;
  readonly kind: AssetKind;
  readonly document: AssetDocument;
  /** 带版本的文档才有内容摘要。 */
  readonly digest?: string;
}

export interface ReferenceStats {
  total: number;
  resolved: number;
  unresolved: number;
  external: number;
}

export interface CollectionResult {
  readonly issues: readonly Issue[];
  readonly references: ReferenceStats;
}

const versionOf = (d: ValidDocument): number | undefined => ('version' in d.document ? d.document.version : undefined);

/**
 * 集合规则（design D11）：把目标目录视为完整的引用范围，检查重复、版本冲突、引用、循环、运行一致性和项目边界。
 * 输入顺序不影响结果：先按文件路径排序再处理。
 */
export function checkCollection(input: readonly ValidDocument[]): CollectionResult {
  const docs = [...input].sort((a, b) => compareText(a.file, b.file));
  const issues: Issue[] = [];
  const stats: ReferenceStats = { total: 0, resolved: 0, unresolved: 0, external: 0 };
  const byId = new Map<string, ValidDocument[]>();
  for (const d of docs) byId.set(d.document.id, [...(byId.get(d.document.id) ?? []), d]);

  checkDuplicates(byId, issues);
  checkProjects(docs, issues);

  /** 取某个 ID 在指定种类下的指定版本；不写版本时取最大版本。 */
  const lookup = (id: string, kind: AssetKind, version?: number): ValidDocument | undefined => {
    const same = (byId.get(id) ?? []).filter((d) => d.kind === kind);
    if (version !== undefined) return same.find((d) => versionOf(d) === version);
    return same.reduce<ValidDocument | undefined>((best, d) => (!best || (versionOf(d) ?? 0) > (versionOf(best) ?? 0) ? d : best), undefined);
  };

  for (const d of docs) {
    const { references, externalLinks } = listReferences(d.document);
    stats.external += externalLinks.length;
    if (externalLinks.length > 0) {
      issues.push(
        issue('info', 'external-link-not-checked', d.file, `有 ${externalLinks.length} 个外部链接未校验，产品不会访问这些地址`, {
          assetId: d.document.id,
        }),
      );
    }
    for (const ref of references) {
      stats.total += 1;
      const at = { pointer: ref.pointer, assetId: d.document.id };
      // 前缀与种类不符已由文档内规则报告，这里只计为未解析
      if (kindOfId(ref.id) !== ref.expectedKind) {
        stats.unresolved += 1;
        continue;
      }
      const latest = lookup(ref.id, ref.expectedKind);
      if (!latest) {
        stats.unresolved += 1;
        issues.push(issue('error', 'reference-dangling', d.file, `引用的 ${ref.expectedKind} ${ref.id} 在校验范围内不存在`, at));
        continue;
      }
      const target = ref.version === undefined ? latest : lookup(ref.id, ref.expectedKind, ref.version);
      if (!target) {
        stats.unresolved += 1;
        issues.push(
          issue('error', 'reference-version-missing', d.file, `找不到 ${ref.id} 第 ${ref.version} 版的内容；历史版本必须以快照或归档形式保留`, at),
        );
        continue;
      }
      if (ref.digest !== undefined && target.digest !== undefined && ref.digest !== target.digest) {
        stats.unresolved += 1;
        issues.push(issue('error', 'reference-digest-mismatch', d.file, `${ref.id} 第 ${ref.version} 版的内容摘要与引用记录不一致`, at));
        continue;
      }
      stats.resolved += 1;
    }
  }

  checkCycles(docs, 'Requirement', (d) => (d as Requirement).parent?.id, issues);
  checkCycles(docs, 'Defect', (d) => (d as Defect).duplicateOf?.id, issues);
  const copies: Copies = (id, kind, version) => (byId.get(id) ?? []).filter((d) => d.kind === kind && versionOf(d) === version);
  checkRuns(docs, lookup, copies, issues);
  return { issues, references: stats };
}

function checkDuplicates(byId: ReadonlyMap<string, ValidDocument[]>, issues: Issue[]): void {
  for (const [id, list] of byId) {
    if (list.length < 2) continue;
    const [first, ...rest] = list as [ValidDocument, ...ValidDocument[]];
    const kinds = new Set(list.map((d) => d.kind));
    if (kinds.size > 1 || !KIND_INFO[first.kind].versioned) {
      for (const d of rest) {
        issues.push(issue('error', 'duplicate-id', d.file, `ID ${id} 已在 ${first.file} 中使用`, { pointer: '/id', assetId: id }));
      }
      continue;
    }
    // 同一 ID 的多个版本合法；同一版本出现多次时内容必须完全相同（例如运行快照副本）
    const byVersion = new Map<number, ValidDocument>();
    for (const d of list) {
      const v = versionOf(d) ?? 0;
      const seen = byVersion.get(v);
      if (!seen) byVersion.set(v, d);
      else if (seen.digest !== d.digest) {
        issues.push(
          issue('error', 'version-conflict', d.file, `${id} 第 ${v} 版与 ${seen.file} 内容不同；修改内容必须提升 version`, {
            pointer: '/version',
            assetId: id,
          }),
        );
      }
    }
  }
}

function checkProjects(docs: readonly ValidDocument[], issues: Issue[]): void {
  const firstFileOf = new Map<string, ValidDocument>();
  for (const d of docs) {
    const project = d.document.project;
    if (project !== undefined && !firstFileOf.has(project)) firstFileOf.set(project, d);
  }
  if (firstFileOf.size < 2) return;
  const names = [...firstFileOf.keys()].sort(compareText);
  for (const name of names) {
    const d = firstFileOf.get(name) as ValidDocument;
    issues.push(
      issue('error', 'project-mismatch', d.file, `校验范围内声明了多个项目：${names.join('、')}；一个资产集合只能属于一个项目`, {
        pointer: '/project',
        assetId: d.document.id,
      }),
    );
  }
}

/** 按最新版本建立"父"关系图，找出所有环（含自引用），每个环只报告一次。 */
function checkCycles(docs: readonly ValidDocument[], kind: AssetKind, next: (d: AssetDocument) => string | undefined, issues: Issue[]): void {
  const latest = new Map<string, ValidDocument>();
  for (const d of docs) {
    if (d.kind !== kind) continue;
    const cur = latest.get(d.document.id);
    if (!cur || (versionOf(d) ?? 0) > (versionOf(cur) ?? 0)) latest.set(d.document.id, d);
  }
  const reported = new Set<string>();
  for (const start of [...latest.keys()].sort(compareText)) {
    const path: string[] = [];
    const index = new Map<string, number>();
    let cur: string | undefined = start;
    while (cur !== undefined && latest.has(cur) && !index.has(cur)) {
      index.set(cur, path.length);
      path.push(cur);
      cur = next((latest.get(cur) as ValidDocument).document);
    }
    if (cur === undefined || !index.has(cur)) continue;
    const cycle = path.slice(index.get(cur));
    const key = [...cycle].sort(compareText).join(',');
    if (reported.has(key)) continue;
    reported.add(key);
    const head = [...cycle].sort(compareText)[0] as string;
    const ordered = [...cycle.slice(cycle.indexOf(head)), ...cycle.slice(0, cycle.indexOf(head)), head];
    const d = latest.get(head) as ValidDocument;
    const field = kind === 'Requirement' ? '/parent' : '/duplicateOf';
    issues.push(issue('error', 'reference-cycle', d.file, `存在循环引用：${ordered.join(' -> ')}`, { pointer: field, assetId: head }));
  }
}

type Lookup = (id: string, kind: AssetKind, version?: number) => ValidDocument | undefined;
type Copies = (id: string, kind: AssetKind, version: number) => ValidDocument[];

function checkRuns(docs: readonly ValidDocument[], lookup: Lookup, copies: Copies, issues: Issue[]): void {
  const executionsBySlot = new Map<string, ValidDocument[]>();
  for (const d of docs) {
    if (d.kind === 'ExecutionRecord') {
      const exe = d.document as ExecutionRecord;
      const slot = `${exe.run.id}\u0000${exe.testCase.id}\u0000${exe.configuration}`;
      executionsBySlot.set(slot, [...(executionsBySlot.get(slot) ?? []), d]);
      checkExecutionPlanned(d, exe, lookup, issues);
    } else if (d.kind === 'Evidence') {
      checkEvidence(d, d.document as Evidence, lookup, issues);
    } else if (d.kind === 'Defect') {
      checkDefectLinks(d, d.document as Defect, lookup, issues);
    } else if (d.kind === 'TestRun') {
      checkFormalBasis(d, d.document as TestRun, copies, issues);
    }
  }
  for (const list of executionsBySlot.values()) {
    for (const d of list.slice(1)) {
      const exe = d.document as ExecutionRecord;
      issues.push(
        issue('error', 'execution-duplicate', d.file, `运行 ${exe.run.id} 中用例 ${exe.testCase.id} 在配置 ${exe.configuration} 下已有执行记录 ${(list[0] as ValidDocument).file}；重试应记录为新的尝试`, {
          assetId: exe.id,
        }),
      );
    }
  }
  for (const d of docs) {
    if (d.kind !== 'TestRun') continue;
    const run = d.document as TestRun;
    if (run.state !== 'completed') continue;
    run.plan.forEach((item, i) =>
      item.configurations.forEach((c) => {
        if (!executionsBySlot.has(`${run.id}\u0000${item.testCase.id}\u0000${c}`)) {
          issues.push(
            issue('warning', 'execution-missing', d.file, `已完成的运行中，用例 ${item.testCase.id} 在配置 ${c} 下没有执行记录，统计时按 Not Run 计`, {
              pointer: pointerOf('plan', i),
              assetId: run.id,
            }),
          );
        }
      }),
    );
  }
}

function checkExecutionPlanned(d: ValidDocument, exe: ExecutionRecord, lookup: Lookup, issues: Issue[]): void {
  const run = lookup(exe.run.id, 'TestRun')?.document as TestRun | undefined;
  if (!run) return;
  const item = run.plan.find(
    (p) => p.testCase.id === exe.testCase.id && p.testCase.version === exe.testCase.version && p.testCase.digest === exe.testCase.digest,
  );
  if (!item) {
    issues.push(
      issue('error', 'execution-not-planned', d.file, `用例 ${exe.testCase.id} 第 ${exe.testCase.version} 版不在运行 ${run.id} 的计划中`, {
        pointer: '/testCase',
        assetId: exe.id,
      }),
    );
  } else if (!item.configurations.includes(exe.configuration)) {
    issues.push(
      issue('error', 'execution-not-planned', d.file, `运行 ${run.id} 没有计划在配置 ${exe.configuration} 下执行用例 ${exe.testCase.id}`, {
        pointer: '/configuration',
        assetId: exe.id,
      }),
    );
  }
}

function checkEvidence(d: ValidDocument, ev: Evidence, lookup: Lookup, issues: Issue[]): void {
  if (!ev.execution) return;
  const exe = lookup(ev.execution.id, 'ExecutionRecord')?.document as ExecutionRecord | undefined;
  if (!exe) return;
  const bad = (pointer: string, message: string): void => {
    issues.push(issue('error', 'reference-inconsistent', d.file, message, { pointer, assetId: ev.id }));
  };
  if (exe.run.id !== ev.run.id) {
    bad('/execution', `执行记录 ${exe.id} 属于运行 ${exe.run.id}，而证据属于运行 ${ev.run.id}`);
    return;
  }
  if (ev.attempt === undefined) return;
  const attempt = exe.attempts.find((a) => a.number === ev.attempt);
  if (!attempt) return bad('/attempt', `执行记录 ${exe.id} 中没有第 ${ev.attempt} 次尝试`);
  if (ev.step === undefined) return;
  const step = attempt.steps.find((s) => s.id === ev.step);
  if (!step) return bad('/step', `第 ${ev.attempt} 次尝试中没有步骤 ${ev.step}`);
  if (ev.assertion !== undefined && !(step.assertions ?? []).some((a) => a.id === ev.assertion)) {
    bad('/assertion', `步骤 ${ev.step} 中没有断言 ${ev.assertion}`);
  }
}

function checkDefectLinks(d: ValidDocument, defect: Defect, lookup: Lookup, issues: Issue[]): void {
  const links = [...(defect.foundIn ?? []).map((l, i) => ({ l, pointer: pointerOf('foundIn', i) }))];
  if (defect.verification) links.push({ l: defect.verification, pointer: '/verification' });
  for (const { l, pointer } of links) {
    const exe = lookup(l.execution.id, 'ExecutionRecord')?.document as ExecutionRecord | undefined;
    if (exe && exe.run.id !== l.run.id) {
      issues.push(
        issue('error', 'reference-inconsistent', d.file, `执行记录 ${exe.id} 属于运行 ${exe.run.id}，不属于 ${l.run.id}`, {
          pointer,
          assetId: defect.id,
        }),
      );
    }
  }
}

/** 正式运行固定的规范类资产在当时未被批准，不能作为正式通过依据（是否放行由门禁能力决定）。 */
function checkFormalBasis(d: ValidDocument, run: TestRun, copies: Copies, issues: Issue[]): void {
  if (run.purpose !== 'formal') return;
  const pinned: { kind: AssetKind; id: string; version: number; pointer: string }[] = [
    ...run.plan.map((p, i) => ({ kind: 'TestCase' as const, ...p.testCase, pointer: pointerOf('plan', i, 'testCase') })),
    ...(run.baseline?.requirements ?? []).map((r, i) => ({ kind: 'Requirement' as const, ...r, pointer: pointerOf('baseline', 'requirements', i) })),
    ...(run.baseline?.acceptanceCriteria ?? []).map((r, i) => ({
      kind: 'AcceptanceCriterion' as const,
      ...r,
      pointer: pointerOf('baseline', 'acceptanceCriteria', i),
    })),
  ];
  const gate = run.baseline?.qualityGatePolicy;
  if (gate) pinned.push({ kind: 'QualityGatePolicy', ...gate, pointer: '/baseline/qualityGatePolicy' });
  // 运行清单所在目录即运行目录；它的 snapshot/ 下保存的是运行开始时的原样副本
  const runDir = d.file.includes('/') ? d.file.slice(0, d.file.lastIndexOf('/') + 1) : '';
  for (const p of pinned) {
    // 优先使用该运行自己的快照：当前文件后来被批准，不能改变历史运行"当时是否已批准"的判断。
    // 没有快照时（例如手工整理的历史数据）退回到旧规则：同一版本的任一副本已批准即不报警。
    const all = copies(p.id, p.kind, p.version);
    const own = all.filter((c) => c.file.startsWith(`${runDir}snapshot/`));
    const found = (own.length > 0 ? own : all).map((c) => c.document);
    const statuses = found.map((t) => ('review' in t ? t.review.status : 'approved'));
    const target = found[0];
    if (target && 'review' in target && !statuses.includes('approved')) {
      issues.push(
        issue('warning', 'formal-run-unapproved-basis', d.file, `正式运行固定的 ${p.id} 第 ${p.version} 版审核状态为 ${target.review.status}，不能作为正式通过依据`, {
          pointer: p.pointer,
          assetId: run.id,
        }),
      );
    }
  }
}
