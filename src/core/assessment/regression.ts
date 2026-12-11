import { createHash } from 'node:crypto';
import { canonicalJson, indexAssets, parseAssetBytes, type AssetScan, type ExecutionRecord, type TestRun } from '../assets/index.js';
import { assess } from './model.js';

const reject = (reason: string) => ({ reportVersion: 1 as const, outcome: 'inconclusive' as const, reason });
const equal = (a: unknown, b: unknown) => canonicalJson(a ?? null) === canonicalJson(b ?? null);

function inspect(scan: AssetScan, caseId: string, configuration: string) {
  const report = assess(scan);
  if (!report.valid || !scan.inspectArtifact) return null;
  const row = report.rows.find(r => r.caseId === caseId && r.configuration === configuration);
  if (!row?.executionId) return null;
  // assess 已对同一批扫描字节、引用及附件做完整核验；此处只索引同一内存输入，不再读磁盘。
  const {documents} = indexAssets({mode:scan.mode, files:scan.files, entries:scan.entries, issues:scan.issues});
  const docs = documents.map(d => d.document);
  const run = docs.find((d): d is TestRun => d.kind === 'TestRun' && d.id === report.run.id);
  const execution = docs.find((d): d is ExecutionRecord => d.kind === 'ExecutionRecord' && d.id === row.executionId);
  if (!run || !execution) return null;
  const evidence = docs.filter(d=>d.kind==='Evidence').filter(d=>d.execution?.id===execution.id && d.run.id===run.id);
  return {run, execution, row, report, evidence};
}

type Step = ExecutionRecord['attempts'][number]['steps'][number];
function assertions(steps: readonly Step[]) {
  return steps.flatMap(s => (s.assertions ?? []).map(a => ({step:s.id, assertion:a.id, expected:a.expected, description:a.description, passed:a.passed})));
}

// 只比较历史断言的原始期望及描述；可公开的结果只含稳定标识和布尔值。
export function compareFailedAssertions(first: readonly Step[], later: readonly Step[]) {
  const failures = assertions(first).filter(f=>!f.passed);
  const current = assertions(later);
  return failures.map(f=>{
    const match = current.filter(k=>k.step===f.step && k.assertion===f.assertion && k.expected===f.expected && k.description===f.description);
    return {step:f.step,assertion:f.assertion,afterPassed:match.length===1 ? match[0]!.passed : null};
  });
}

type TableProof={executionDigest:string;fixtureDigest:string;runnerDigest:string;evidencePolicyDigest:string;sourceDigest:string;round:number};
function tableProof(run:TestRun,bytes:Uint8Array|undefined):TableProof|null{
  const pins=run.execution?.scripts?.filter(s=>s.path==="table-core-binding.txt")??[];
  if(pins.length!==1||!bytes||bytes.length>2048||bytes.length!==pins[0]?.size||
    "sha256:"+createHash("sha256").update(bytes).digest("hex")!==pins[0].digest)return null;
  const data=parseAssetBytes(bytes,"table-core-binding.txt","json");
  if(!data.ok||!data.value||typeof data.value!=="object"||Array.isArray(data.value))return null;
  const d=data.value as Record<string,unknown>;
  const digests=["executionDigest","fixtureDigest","runnerDigest","evidencePolicyDigest","sourceDigest"] as const;
  if(Object.keys(d).length!==8||d.version!==1||d.runId!==run.id||typeof d.round!=="number"||
    ![1,2,3].includes(d.round)||digests.some(k=>typeof d[k]!=="string"||!/^sha256:[a-f0-9]{64}$/u.test(d[k])))return null;
  return {round:d.round,executionDigest:d.executionDigest as string,fixtureDigest:d.fixtureDigest as string,
    runnerDigest:d.runnerDigest as string,evidencePolicyDigest:d.evidencePolicyDigest as string,sourceDigest:d.sourceDigest as string};
}
function executionBaseline(execution: TestRun['execution'],skipTableProof=false) {
  if(skipTableProof&&execution?.scripts)
    return {...execution,scripts:execution.scripts.filter(s=>s.path!=="table-core-binding.txt")};
  if (execution?.declarativeWeb?.scenarioBinding) {
    // 每组的夹具／轮次旁车不同；公共执行摘要已绑定四组矩阵，不能丢掉公共计划或审核基线。
    const {planDigest,reviewDigest,executionDigest}=execution.declarativeWeb;
    return {...execution,declarativeWeb:{planDigest,reviewDigest,executionDigest}};
  }
  if (!execution?.declarativeApi) return execution;
  // 观测摘要属于每次运行的结果，不属于固定的计划与执行器基线。
  return {...execution, declarativeApi: {planDigest: execution.declarativeApi.planDigest}};
}

// 只读比较已有的正式记录；不是根因定位、修复审批或新的执行授权。
export function compareRegression(before: AssetScan, after: AssetScan, caseId: string, configuration: string,tableBytes?:readonly [Uint8Array|undefined,Uint8Array|undefined]) {
  const a = inspect(before,caseId,configuration), b = inspect(after,caseId,configuration);
  if (!a || !b) return reject('invalid-run-or-missing-slot');
  const x = a.run, y = b.run;
  if (x.id === y.id || !x.finishedAt || !y.finishedAt || !Number.isFinite(Date.parse(x.finishedAt)) ||
      !Number.isFinite(Date.parse(y.startedAt)) || Date.parse(x.finishedAt) > Date.parse(y.startedAt)) return reject('run-order');
  if ([x,y].some(r => r.purpose !== 'formal' || r.state !== 'completed')) return reject('formal-completed-required');
  if (!x.environment.baseUrl || !equal(x.environment,y.environment) || !equal(x.project,y.project) ||
      !equal(x.stage,y.stage)) return reject('target-mismatch');
  const table=x.labels?.includes("supervised-table-core")||y.labels?.includes("supervised-table-core")||false;
  if(table){
    const p=tableProof(x,tableBytes?.[0]),q=tableProof(y,tableBytes?.[1]);
    if(!x.labels?.includes("supervised-table-core")||!y.labels?.includes("supervised-table-core")||
      !p||!q||p.round!==2||q.round!==3||p.fixtureDigest===q.fixtureDigest||
      ["executionDigest","runnerDigest","evidencePolicyDigest","sourceDigest"].some(k=>p[k as keyof TableProof]!==q[k as keyof TableProof])||
      [a,b].some(v=>["run:table-core-policy-binding","run:table-evidence"].some(rule=>
        v.report.gate.checks.find(c=>c.id===rule)?.outcome!=="pass")))return reject("table-core-binding-or-evidence-mismatch");
  }
  if (!x.execution?.scripts?.length || !equal(executionBaseline(x.execution,table),executionBaseline(y.execution,table))) return reject('execution-mismatch');
  if (!equal(x.configurations,y.configurations) || !equal(x.plan,y.plan) || !equal(x.baseline,y.baseline)) return reject('baseline-or-plan-mismatch');
  if ([a,b].some(v=>v.report.gate.checks.find(c=>c.id==='run:approval')?.outcome!=='pass')) return reject('unapproved-snapshot');
  if ([a,b].some(v=>v.run.execution?.declarativeApi &&
    v.report.gate.checks.find(c=>c.id==='run:declarative-api-evidence')?.outcome!=='pass')) return reject('declarative-observation-missing');
  // Web 执行摘要还绑定运行器、超时及轮次预算，不能当作一次性授权标识而忽略。
  if ([a,b].some(v=>v.run.execution?.declarativeWeb &&
    v.report.gate.checks.find(c=>c.id==='run:declarative-web-evidence')?.outcome!=='pass')) return reject('web-observation-or-screenshot-missing');
  const candidate = a.report.candidates.find(c=>c.executionId===a.execution.id);
  if (!candidate || !candidate.evidence.length || a.row.status!=='Failed' || a.report.gate.outcome!=='blocked') return reject('no-evidenced-blocked-failure');
  const first = a.execution.attempts.find(t=>t.number===candidate.attempt), last = b.execution.attempts.at(-1);
  if (!first || !last) return reject('attempt-missing');
  const observed = compareFailedAssertions(first.steps,last.steps);
  const links = b.evidence.filter(e=>e.attempt===last.number || (e.attempt===undefined && b.execution.attempts.length===1)).map(e=>e.id);
  if (!observed.length || !links.length) return reject('recovery-evidence-or-failure-missing');
  const recovered = b.row.status==='Passed' && b.report.gate.outcome==='passed' && observed.every(k=>k.afterPassed===true);
  return {reportVersion:1 as const, outcome:recovered?'observed-recovery' as const:'recovery-not-established' as const,
    scope:{caseId,configuration,testCase:a.execution.testCase,criteria:candidate.criteria,requirements:candidate.requirements},
    before:{runId:x.id,executionId:a.execution.id,status:a.row.status,gate:a.report.gate.outcome,candidateId:candidate.id,evidence:candidate.evidence},
    after:{runId:y.id,executionId:b.execution.id,status:b.row.status,gate:b.report.gate.outcome,evidence:links},
    assertions:observed,rootCause:null,businessAcceptance:'not-assessed' as const};
}
