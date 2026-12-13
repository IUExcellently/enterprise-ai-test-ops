import {createHash} from 'node:crypto';
import {canonicalJson} from '../assets/index.js';
import {writeResultWorkbookSheets} from '../table-results/xlsx.js';
import type {compareUiFidelity} from './fidelity.js';

type Comparison=ReturnType<typeof compareUiFidelity>;
export type LabFormat='json'|'html'|'csv'|'xlsx';
export type LabReportInput={
  mode:'normal'|'fault'|'recovery'; viewport:'desktop'|'tablet'|'mobile';
  observationSessionId:string; actualSourceDigest:string; comparison:Comparison;
  context:unknown; diagnostics:unknown; observation:unknown; pixel?:unknown;
};
const hash=(v:string)=>'sha256:'+createHash('sha256').update(v).digest('hex');
export function projectFidelityLabReport(input:LabReportInput){
  const groups=new Map<string,string[]>();
  for(const f of input.comparison.findings){
    const metrics=groups.get(f.component)??[];
    if(f.outcome==='different'&&(f.severity==='major'||f.severity==='critical')){
      metrics.push(f.metric);groups.set(f.component,metrics);
    }
  }
  const candidates=[...groups.entries()].map(([component,metrics])=>({
    id:'ui-candidate-'+hash(canonicalJson([input.comparison.referenceDigest,input.viewport,component,metrics])).slice(7,23),
    component,metrics,classification:'candidate' as const
  }));
  return {version:1 as const,kind:'synthetic-ui-fidelity-report' as const,formalGate:false as const,
    nativeRunStore:false as const,...input,candidates};
}
type Report=ReturnType<typeof projectFidelityLabReport>;
function cell(s:unknown):string{
  if(s===undefined||s===null)return '';
  if(typeof s==='string')return s;
  if(typeof s==='number'||typeof s==='boolean')return String(s);
  return canonicalJson(s);
}
const html=(s:unknown)=>cell(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const csv=(s:unknown)=>{const value=cell(s);return '"'+(/^[=+@-]/u.test(value)&&typeof s==='string'?"'":'')+value.replaceAll('"','""')+'"';};
export function renderFidelityLabReport(r:Report,format:LabFormat){
  if(format==='json')return Buffer.from(canonicalJson(r)+'\n');
  const meta=[
    ['模式','视口','状态','参考版本','原件摘要','实测摘要','观测标识','正式门禁'],
    [r.mode,r.viewport,r.comparison.status,r.comparison.referenceRevision,r.comparison.sourceDigest,r.comparison.evidenceDigest,r.observationSessionId,'未连接'],
    ['来源上下文',cell(r.context),'布局诊断',cell(r.diagnostics),'像素对照',cell(r.pixel),'不可判定原因',r.comparison.reasons.join('；')]
  ];
  const finding=[
    ['模式','视口','组件','实际元素','指标','参考值','实际值','差值','容差','单位','严重度','人工确认','结论','证据摘要'],
    ...r.comparison.findings.map(f=>[r.mode,r.viewport,f.component,f.actualId,f.metric,cell(f.expected),cell(f.actual),f.delta??'',f.tolerance,f.unit,
      f.severity,f.reviewRequired?'是':'否',f.outcome,r.comparison.evidenceDigest])
  ];
  const defect=[
    ['候选 ID','视口','组件','差异指标','状态'],
    ...r.candidates.map(c=>[c.id,r.viewport,c.component,c.metrics.join('；'),c.classification])
  ];
  if(format==='csv')return Buffer.from('\uFEFF'+finding.map(row=>row.map(csv).join(',')).join('\r\n')+'\r\n');
  const sheets=[{name:'工程概况',rows:meta},{name:'差异明细',rows:finding},{name:'候选缺陷',rows:defect}];
  if(format==='xlsx')return writeResultWorkbookSheets(sheets);
  return Buffer.from('<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>合成 UI 高保真报告</title>'+
    '<h1>合成 UI 高保真工程报告</h1><p>此报告不替代原生 RunStore 或正式门禁。</p>'+sheets.map(s=>
      '<h2>'+s.name+'</h2><table>'+s.rows.map((row,i)=>'<tr>'+row.map(x=>i?'<td>'+html(x)+'</td>':'<th>'+html(x)+'</th>').join('')+'</tr>').join('')+'</table>').join('')+'</html>');
}
