import {validAssertionValue} from '../project-explorer/personnel-v5.js';
import {canonicalJson,isValidAssetId,type TestStatus} from '../assets/index.js';
import {digestTableBytes} from '../table-intake/review.js';
import {csvCell} from '../table-results/index.js';
import {writeResultWorkbookSheets} from '../table-results/xlsx.js';

type ObservationValue=boolean|string|number|readonly string[];
export type ReviewedBatchReport={
  version:1;kind:'reviewed-synthetic-batch-report';batchId:string;ledgerHead:string;gate:'passed'|'blocked';
  budget:{consumedCases:number;remainingCases:number;consumedUnits:number;remainingUnits:number};
  cases:readonly {
    caseId:string;caseVersion:number;planDigest:string|null;assetDigest?:string;status:TestStatus;reason:string;
    reservedRunId:string|null;runId:string|null;caseGate:'passed'|'blocked'|null;
    evidenceId:string|null;evidenceDigest:string|null;candidateIds:readonly string[];
    browser:string|null;viewport:string|null;
    assertions:readonly {stepId:string;step:string;expectations:string;id:string;kind:string;expected:ObservationValue;actual:ObservationValue;passed:boolean;observedAt:string}[];
  }[];
};
const deny=():never=>{throw Error('reviewed-batch-report-invalid');};
const digest=(s:unknown)=>typeof s==='string'&&/^sha256:[0-9a-f]{64}$/u.test(s);
const object=(v:unknown)=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:deny();
const exact=(v:unknown,keys:string)=>{const r=object(v);return Object.keys(r).sort().join(' ')===keys?r:deny();};
const id=(v:unknown,k:'TestCase'|'TestRun'|'Evidence'):v is string=>typeof v==='string'&&isValidAssetId(k,v);
// eslint-disable-next-line no-control-regex
const text=(v:unknown,limit=1024)=>typeof v==='string'&&v.length<=limit&&!/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/u.test(v);
const bounded=(v:unknown,max=1024)=>typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=max;
const showValue=(v:ObservationValue)=>Array.isArray(v)?JSON.stringify(v):String(v);
const fullStatuses=['Passed','Failed','Blocked','Skipped','Not Run','Flaky','Error'];
const xmlEscape=(s:string|number)=>String(s).replace(/[&<>"']/gu,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]??c));

/** 报告输入是已固化的本地投影；摘要由调用方独立固定，不是签名或运行授权。 */
export function encodeReviewedBatchReport(value:ReviewedBatchReport){
  const bytes=Buffer.from(canonicalJson(value)+'\n');
  return {bytes,digest:digestTableBytes(bytes)};
}

export function validateReviewedBatchReport(value:unknown):ReviewedBatchReport{
  const m=exact(value,'batchId budget cases gate kind ledgerHead version');
  const budget=exact(m.budget,'consumedCases consumedUnits remainingCases remainingUnits');
  if(m.version!==1||m.kind!=='reviewed-synthetic-batch-report'||!text(m.batchId,96)||!digest(m.ledgerHead)||
    (m.gate!=='passed'&&m.gate!=='blocked')||!Object.values(budget).every(x=>bounded(x,2048))||
    !Array.isArray(m.cases)||m.cases.length<1||m.cases.length>16)return deny();
  const cases=new Set<string>(),runs=new Set<string>();
  let reserved=0,eligible=0;
  for(const item of m.cases){
    const exclusion=object(item).reason==='explicit-excluded';
    const fields='assertions browser candidateIds caseGate caseId caseVersion evidenceDigest evidenceId planDigest reason reservedRunId runId status viewport';
    const c=exact(item,exclusion?'assertions assetDigest'+fields.slice('assertions'.length):fields);
    if(!id(c.caseId,'TestCase')||cases.has(c.caseId)||!bounded(c.caseVersion,1e8)||c.caseVersion===0||
      (exclusion?c.planDigest!==null||!digest(c.assetDigest)||c.status!=='Skipped'||c.reservedRunId!==null||c.runId!==null:!digest(c.planDigest))||
      !fullStatuses.includes(String(c.status))||!text(c.reason,128)||
      (c.reservedRunId!==null&&(!id(c.reservedRunId,'TestRun')||runs.has(c.reservedRunId)))||
      !Array.isArray(c.assertions)||c.assertions.length>64||!Array.isArray(c.candidateIds)||c.candidateIds.length>32||
      c.candidateIds.some(x=>!text(x,128)))return deny();
    cases.add(c.caseId);if(!exclusion)eligible++;
    if(id(c.reservedRunId,'TestRun')){runs.add(c.reservedRunId);reserved++;}
    if(c.runId===null){
      if(c.assertions.length||c.evidenceId!==null||c.evidenceDigest!==null||c.caseGate!==null||c.candidateIds.length||
        c.browser!==null||c.viewport!==null||['Passed','Failed','Flaky'].includes(String(c.status)))return deny();
      continue;
    }
    if(c.runId!==c.reservedRunId||!c.assertions.length||!digest(c.evidenceDigest)||!id(c.evidenceId,'Evidence')||
      !text(c.browser,96)||!c.browser||!text(c.viewport,96)||!c.viewport)return deny();
    const aids=new Set<string>();
    for(const a of c.assertions){
      const q=exact(a,'actual expectations expected id kind observedAt passed step stepId');
      if(![q.id,q.kind,q.stepId,q.observedAt].every(x=>text(x,128))||aids.has(String(q.id))||
        !text(q.step)||!text(q.expectations)||!Number.isFinite(Date.parse(String(q.observedAt)))||
        !validAssertionValue(q.kind,q.expected)||!validAssertionValue(q.kind,q.actual)||q.passed!==(canonicalJson(q.expected)===canonicalJson(q.actual)))return deny();
      aids.add(String(q.id));
    }
    const all=c.assertions.every(a=>object(a).passed===true);
    if(c.status!==(all?'Passed':'Failed')||c.caseGate!==(all?'passed':'blocked'))return deny();
  }
  if(!eligible||budget.consumedCases!==reserved||m.gate!==(m.cases.every(c=>object(c).status==='Passed'||object(c).reason==='explicit-excluded')?'passed':'blocked'))return deny();
  return m as ReviewedBatchReport;
}
const labels:Record<string,string>={
  'explicit-excluded':'已审范围显式排除','dependency-blocked':'依赖用例失败','budget-blocked':'批次预算不足','stopped':'因安全异常，后续未运行',
  'indeterminate':'结果未核实，禁止重跑','safety-stop':'因安全异常暂停','pending':'未派发',
  'running':'已预留，结果未核实','failed':'必要断言失败','passed':'必要断言全部通过',
};
export function reviewedBatchReportTables(value:ReviewedBatchReport){
  const m=validateReviewedBatchReport(value);
  const overview=[
    ['批次','账本链头','门禁','已消费用例','剩余用例预算','已消费单位','剩余单位预算','总用例','已批准纳入','显式排除'],
    [m.batchId,m.ledgerHead,m.gate,m.budget.consumedCases,m.budget.remainingCases,m.budget.consumedUnits,m.budget.remainingUnits,m.cases.length,
      m.cases.filter(c=>c.reason!=='explicit-excluded').length,m.cases.filter(c=>c.reason==='explicit-excluded').length],
  ];
  const cases=[
    ['用例','版本','状态','原因','预留 Run','已确认 Run','用例门禁','候选缺陷','浏览器','视口','计划或排除资产摘要','证据','证据摘要'],
    ...m.cases.map(c=>[c.caseId,c.caseVersion,c.status,labels[c.reason]??c.reason,c.reservedRunId??'',c.runId??'',c.caseGate??'',
      c.candidateIds.join('；'),c.browser??'',c.viewport??'',c.planDigest??c.assetDigest??'',c.evidenceId??'',c.evidenceDigest??'']),
  ];
  const assertions=[
    ['用例','版本','Run','步骤','操作','预期版本','断言','类型','预期值','实际值','断言状态','观测时间','证据'],
    ...m.cases.flatMap(c=>c.assertions.map(a=>[c.caseId,c.caseVersion,c.runId??'',a.stepId,a.step,a.expectations,a.id,a.kind,
      showValue(a.expected),showValue(a.actual),a.passed?'Passed':'Failed',a.observedAt,c.evidenceId??''])),
  ];
  return {overview,cases,assertions};
}
export type ReviewedBatchReportFormat='json'|'html'|'csv'|'xlsx';
export function renderReviewedBatchReport(m:ReviewedBatchReport,format:ReviewedBatchReportFormat):Buffer{
  const {overview,cases,assertions}=reviewedBatchReportTables(m);
  if(format==='json')return encodeReviewedBatchReport(m).bytes;
  const sheets=[{name:'批次概览',rows:overview},{name:'用例与门禁',rows:cases},{name:'逐断言',rows:assertions}];
  if(format==='xlsx')return writeResultWorkbookSheets(sheets);
  if(format==='csv'){
    const head=['批次','批次门禁','用例','版本','状态','原因','预留 Run','已确认 Run','用例门禁','候选缺陷','浏览器','视口','计划或排除资产摘要','证据','证据摘要',
      '步骤','操作','预期版本','断言','类型','预期值','实际值','断言状态','观测时间'];
    const rows=cases.slice(1).flatMap(c=>{
      const details=assertions.slice(1).filter(a=>a[0]===c[0]);
      return details.length?details.map(d=>[m.batchId,m.gate,...c,...d.slice(3,-1)]):[[m.batchId,m.gate,...c,...Array<string>(9).fill('')]];
    });
    return Buffer.from('\uFEFF'+[head,...rows].map(r=>r.map(csvCell).join(',')).join('\r\n')+'\r\n');
  }
  if(format!=='html')return deny();
  return Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>合成批次报告</title>'+
    '<h1>受信合成批次报告</h1><p>固定摘要的本地投影，不是执行授权或生产验收。</p>'+sheets.map(s=>
      '<h2>'+s.name+'</h2><table>'+s.rows.map((r,i)=>'<tr>'+r.map(v=>i===0?'<th>'+xmlEscape(v)+'</th>':'<td>'+xmlEscape(v)+'</td>').join('')+'</tr>').join('')+'</table>').join('')+'</html>\n');
}
