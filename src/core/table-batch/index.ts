import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';

export interface TableBatchPlan {
  /** 已审核材料的摘要；本模块不授予执行权限。 */
  reviewDigest:string;
  cases:readonly {id:string;dependsOn:readonly string[];units:number}[];
  maxCases:number;maxUnits:number;
}
type Outcome='passed'|'failed'|'safety-stop'|'indeterminate';
type Entry={id:string;outcome:'running'|Outcome};
export interface TableCheckpoint {planDigest:string;entries:readonly Entry[]}
const invalid=():never=>{throw new Error('invalid-table-batch');};
const array=(v:unknown):boolean=>Array.isArray(v);
const natural=(v:number)=>Number.isSafeInteger(v)&&v>=0;
const digest=(p:TableBatchPlan)=>'sha256:'+createHash('sha256').update('table-batch:v1\0'+canonicalJson(p)).digest('hex');

/** 顺序由审核顺序确定，依赖必须在前。每个预留立即消耗预算，不退款。 */
export function createTableBatch(p:TableBatchPlan):TableCheckpoint {
  if(!/^sha256:[0-9a-f]{64}$/u.test(p.reviewDigest)||!array(p.cases)||!p.cases.length||
    p.cases.length>128||!natural(p.maxCases)||!natural(p.maxUnits))return invalid();
  const seen=new Set<string>();
  for(const row of p.cases){
    if(!row||typeof row!=='object'||typeof row.id!=='string'||!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/u.test(row.id)||seen.has(row.id)||
      !natural(row.units)||row.units<1||!array(row.dependsOn)||new Set(row.dependsOn).size!==row.dependsOn.length||
      !row.dependsOn.every((d:string)=>seen.has(d)))return invalid();
    seen.add(row.id);
  }
  return {planDigest:digest(p),entries:[]};
}
function candidate(p:TableBatchPlan, entries:readonly Entry[]){
  const state=new Map(entries.map(e=>[e.id,e.outcome]));
  if(entries.some(e=>e.outcome==='safety-stop'||e.outcome==='indeterminate'||e.outcome==='running'))return undefined;
  return p.cases.find(c=>!state.has(c.id)&&c.dependsOn.every(d=>state.get(d)==='passed'));
}
function capacity(p:TableBatchPlan,entries:readonly Entry[],units:number){
  const used=new Set(entries.map(e=>e.id));
  let remaining=p.maxUnits;
  for(const c of p.cases)if(used.has(c.id))remaining-=c.units;
  return entries.length<p.maxCases&&remaining>=units;
}
function verify(p:TableBatchPlan,s:TableCheckpoint){
  if(createTableBatch(p).planDigest!==s.planDigest||!array(s.entries)||s.entries.length>p.cases.length)return invalid();
  const prev:Entry[]=[];
  for(const e of s.entries){
    const c=candidate(p,prev);
    if(!e||typeof e!=='object'||!c||e.id!==c.id||!capacity(p,prev,c.units)||!['running','passed','failed','safety-stop','indeterminate'].includes(e.outcome))return invalid();
    prev.push(e);
  }
}
/** 调用方须持有唯一写锁并原子持久化新检查点后，才能交给已批准的执行器。 */
export function reserveTableCase(p:TableBatchPlan,s:TableCheckpoint){
  verify(p,s);
  const c=candidate(p,s.entries);
  if(!c||!capacity(p,s.entries,c.units))return {id:null,checkpoint:s};
  return {id:c.id,checkpoint:{...s,entries:[...s.entries,{id:c.id,outcome:'running' as const}]}};
}
/** 仅接收可信执行器已经裁决的结果；未观测不等于通过。 */
export function finishTableCase(p:TableBatchPlan,s:TableCheckpoint,id:string,outcome:Outcome):TableCheckpoint{
  verify(p,s);
  const last=s.entries.at(-1);
  if(!last||last.id!==id||last.outcome!=='running'||!['passed','failed','safety-stop','indeterminate'].includes(outcome))return invalid();
  return {...s,entries:[...s.entries.slice(0,-1),{id,outcome}]};
}
export function recoverTableBatch(p:TableBatchPlan,s:TableCheckpoint):TableCheckpoint{
  verify(p,s);
  const last=s.entries.at(-1);
  return last?.outcome==='running'?finishTableCase(p,s,last.id,'indeterminate'):s;
}
export function inspectTableBatch(p:TableBatchPlan,s:TableCheckpoint){
  verify(p,s);
  const states=new Map<string,string>(s.entries.map(e=>[e.id,e.outcome]));
  const stopped=s.entries.some(e=>e.outcome==='indeterminate'||e.outcome==='safety-stop');
  const c=candidate(p,s.entries);
  const exhausted=c!==undefined&&!capacity(p,s.entries,c.units);
  return p.cases.map(row=>{
    const state=states.get(row.id)??(row.dependsOn.some(d=>['failed','dependency-blocked'].includes(states.get(d)??''))?'dependency-blocked':
      stopped?'stopped':exhausted?'budget-blocked':'pending');
    states.set(row.id,state);
    return {id:row.id,state};
  });
}
