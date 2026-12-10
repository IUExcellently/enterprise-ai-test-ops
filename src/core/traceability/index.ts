import { compareText, indexAssets, type AssetScan, type Requirement, type AcceptanceCriterion, type TestCase, type Ref } from '../assets/index.js';

type Norm = Requirement | AcceptanceCriterion | TestCase;
const key = (d: { id: string; version: number }) => d.id + '@' + d.version;
const node = (d: Norm) => ({ id: d.id, version: d.version, review: d.review.status });

/** 仅报告资产声明，绝不解析脚本或读取业务文本。 */
export function traceAssets(scan: AssetScan) {
  if (scan.mode !== 'collection' || scan.issues.length) throw new Error('需要完整、可读的资产目录');
  const { documents, report } = indexAssets({mode: scan.mode, files: scan.files, entries: scan.entries, issues: []});
  if (!report.ok) throw new Error('资产校验失败；请运行 testops validate');
  const docs: Norm[] = [];
  const latest = new Map<string, number>();
  const seen = new Set<string>();
  for (const { document: d } of documents) {
    if (d.kind === 'QualityGatePolicy') continue;
    if (d.kind !== 'Requirement' && d.kind !== 'AcceptanceCriterion' && d.kind !== 'TestCase')
      throw new Error('请使用规范资产目录，而非运行或缺陷目录');
    if (seen.has(key(d))) throw new Error('同一版本存在多个副本');
    seen.add(key(d));
    docs.push(d);
    latest.set(d.id, Math.max(latest.get(d.id) ?? 0, d.version));
  }
  if (!docs.length) throw new Error('目录没有可追溯的规范资产');
  docs.sort((a,b) => compareText(a.id,b.id) || a.version-b.version);
  const resolve = (r: Ref) => {
    const version = r.version ?? latest.get(r.id);
    if (version === undefined) throw new Error('无法解析引用');
    return key({id:r.id, version});
  };
  const covered = new Set<string>();
  const linked = new Set<string>();
  const cases = docs.filter(d=>d.kind === 'TestCase').map(d=>{
    const criteria = [...new Set(d.covers.map(resolve))].sort(compareText);
    criteria.forEach(id=>covered.add(id));
    return { ...node(d), criteria, testType: d.testType, automation: d.automation?.status ?? 'none', entryDeclared: !!d.automation?.entry };
  });
  const criteria = docs.filter(d=>d.kind === 'AcceptanceCriterion').map(d=>{
    const requirement = resolve(d.requirement);
    linked.add(requirement);
    return {...node(d), requirement, verification: d.verification ?? 'unspecified', missingCase: !covered.has(key(d))};
  });
  const requirements = docs.filter(d=>d.kind === 'Requirement').map(d=>({...node(d), missingCriterion: !linked.has(key(d))}));
  return {reportVersion:1 as const, requirements, criteria, cases};
}
