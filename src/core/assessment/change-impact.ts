import { createHash } from 'node:crypto';
import { assess } from './model.js';
import { compareRegression } from './regression.js';
import type { AssetScan } from '../assets/index.js';

export type ChangedPath = { status: 'A'|'D'|'M'|'T'|'R'; path: string; previous?: string };
export type ChangeSet = { base: string; target: string; changes: ChangedPath[] };
export const commitId = (s: unknown): s is string => typeof s === 'string' && /^(?:[a-f0-9]{40}|[a-f0-9]{64})$/u.test(s);
export function safeRelative(s: unknown): s is string {
  return typeof s === 'string' && s.length > 0 && s.length <= 512 && !/[\\:]/u.test(s) && [...s].every(ch=>ch.charCodeAt(0)>=32 && ch.charCodeAt(0)!==127) &&
    s.split('/').every(p => p && p !== '.' && p !== '..' && p.toLowerCase() !== '.git');
}
const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const keys = (v: Record<string, unknown>, names: string[]) => Object.keys(v).length === names.length && names.every(n => Object.hasOwn(v,n));
const paths = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 128 && v.every(safeRelative) && new Set(v).size === v.length;
const invalid = (): never => { throw new Error('invalid-impact-map'); };

// 映射只是可追溯的设计输入，不证明完整源码依赖、缺陷根因或执行许可。
export function recommendRegression(diff: ChangeSet, input: unknown) {
  if (!record(input) || !keys(input,['version','base','target','cases']) || input.version !== 1 ||
      input.base !== diff.base || input.target !== diff.target || !Array.isArray(input.cases) ||
      input.cases.length < 1 || input.cases.length > 512) return invalid();
  const seen = new Set<string>(), covered = new Set<string>();
  const changed = new Set(diff.changes.flatMap(c=>c.previous ? [c.path,c.previous] : [c.path]));
  const rows = input.cases.map((c: unknown) => {
    if (!record(c) || !keys(c,['caseId','direct','dependencies','critical']) || typeof c.caseId !== 'string' ||
        !/^tc-[a-z0-9][a-z0-9-]{0,95}$/u.test(c.caseId) || seen.has(c.caseId) || typeof c.critical !== 'boolean' ||
        !paths(c.direct) || !paths(c.dependencies)) return invalid();
    seen.add(c.caseId);
    const direct=c.direct.filter(p=>changed.has(p)), indirect=c.dependencies.filter(p=>changed.has(p));
    for (const p of [...direct,...indirect]) covered.add(p);
    return {caseId:c.caseId,critical:c.critical,direct,indirect};
  });
  const unlinked = [...changed].filter(p=>!covered.has(p)).sort();
  const recommendations = rows.map(c => ({caseId:c.caseId, direct:c.direct, dependencies:c.indirect,
    priority:c.direct.length || c.critical ? 'required' : c.indirect.length ? 'recommended' : unlinked.length ? 'manual-review' : 'optional',
    reason:c.direct.length ? 'direct-file-changed' : c.critical ? 'critical-case-preserved' : c.indirect.length ? 'mapped-dependency-changed' : unlinked.length ? 'unmapped-change-review' : 'no-mapped-change'}));
  return {version:1,scope:'declared-mapping-only',base:diff.base,target:diff.target,changes:diff.changes,
    recommendations,unknownPaths:unlinked,executionAuthorized:false,completeCoverage:false};
}

export function regressionDossier(before: AssetScan, after: AssetScan, caseId: string, configuration: string, diff: ChangeSet) {
  const a=assess(before), b=assess(after);
  if (!a.valid || !b.valid || !before.inspectArtifact || !after.inspectArtifact || !commitId(diff.base) || !commitId(diff.target) ||
      diff.base===diff.target || a.run.revision!==diff.base || b.run.revision!==diff.target)
    return {outcome:'inconclusive',reason:'revision-or-run-unverified',closed:false};
  const result=compareRegression(before,after,caseId,configuration);
  if (result.outcome==='inconclusive') return {...result,closed:false};
  const candidate=a.candidates.find(c=>c.id===result.before.candidateId);
  if (!candidate) return {outcome:'inconclusive',reason:'candidate-missing',closed:false};
  // 只导出结构化标识。原始响应、自由文本和个人数据可能出现在失败描述中，不复制入回归报告。
  const assertions=result.assertions.map(({step,assertion})=>({step,assertion}));
  const signature=createHash('sha256').update(JSON.stringify([result.scope.testCase,configuration,assertions])).digest('hex');
  return {version:1,...result,base:diff.base,target:diff.target,closed:false,reproduction:'not-rerun',
    candidate:{id:candidate.id,caseId,configuration,attempt:candidate.attempt,environment:candidate.environment,
      requirements:candidate.requirements,criteria:candidate.criteria,evidence:candidate.evidence,assertions,
      category:a.run.declarativeApi||a.run.reviewedApi?'api-assertion':'business-or-ui-assertion',
      groupingHint:'sha256:'+signature,severity:'manual-review',rootCause:null}};
}
