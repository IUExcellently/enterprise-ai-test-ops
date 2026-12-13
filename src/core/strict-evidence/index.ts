import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/index.js';
import { evidenceAdmission } from '../evidence-budget/index.js';

export type EvidenceExecutor='formal-ui-numeric'|'reviewed-dispatch-core'|'table-core'|'scenario-core'|'form-core'|'declarative-api'|'reviewed-api-test'|'playwright-test'|'chrome-mcp'|'ui-reference';
export type StrictEvidenceRole='observation'|'failed-viewport-png';
type Slot={id:string;width:number;height:number};
const MiB=1024*1024;
const rules=Object.freeze({
  'formal-ui-numeric':{observationBytes:32768,failureBytes:0,maxItems:1,maxRunBytes:32768},
  'table-core':{observationBytes:4096,failureBytes:8*MiB,maxItems:8,maxRunBytes:16*MiB+16384},
  'reviewed-dispatch-core':{observationBytes:32768,failureBytes:0,maxItems:1,maxRunBytes:32768},
  'scenario-core':{observationBytes:65536,failureBytes:8*MiB,maxItems:8,maxRunBytes:32*MiB+262144},
});
type Profile=keyof typeof rules;
const reject=():never=>{throw new Error('strict-evidence-rejected');};
const sha=(b:string|Uint8Array)=>'sha256:'+createHash('sha256').update(b).digest('hex');
export function strictEvidenceDigest(executor:EvidenceExecutor){
  if(!Object.hasOwn(rules,executor))return reject();
  return sha(canonicalJson({version:1,executor,rules:rules[executor as Profile],
    allow:rules[executor as Profile].failureBytes?['observation','failed-viewport-png']:['observation'],default:'deny',storage:'private-run-stage',unexpected:'block'}));
}

/** 同一轮共享预算；证据必须由已注册的受控执行器提供，不能把 Reporter 过滤当作准入。 */
export function createStrictEvidence(executor:EvidenceExecutor,reviewDigest:string,expected:readonly Slot[]){
  const digest=strictEvidenceDigest(executor);
  if(digest!==reviewDigest || !expected.length || expected.length>4 ||
    new Set(expected.map(v=>v.id)).size!==expected.length || expected.some(v=>!/^[a-z0-9-]{1,48}$/u.test(v.id)||
      ![v.width,v.height].every(n=>Number.isSafeInteger(n)&&n>=1&&n<=4096)))return reject();
  const budget=rules[executor as Profile];
  const slots=new Map(expected.map(v=>[v.id,{...v}]));
  const items=new Map<string,{digest:string;size:number}>();
  let bytes=0;
  function admit(slot:Slot,role:StrictEvidenceRole,raw:Buffer,outcome:'passed'|'failed'|'blocked',validate:(b:Buffer)=>boolean){
    const view=slots.get(slot.id),key=slot.id+'/'+role;
    if(!view||view.width!==slot.width||view.height!==slot.height||outcome==='blocked'||
      (role!=='observation'&&role!=='failed-viewport-png')||role==='failed-viewport-png'&&outcome!=='failed'||
      items.has(key)||items.size>=budget.maxItems||!raw.length||raw.length>(role==='observation'?budget.observationBytes:budget.failureBytes)||
      bytes>budget.maxRunBytes-raw.length||evidenceAdmission(role==='observation'?'other':'screenshot',raw.length,bytes)||!validate(raw))return reject();
    const pin={digest:sha(raw),size:raw.length};
    items.set(key,pin);bytes+=raw.length;
    return (source:Buffer)=>source.length===pin.size&&sha(source)===pin.digest&&validate(source);
  }
  function complete(outcomes:ReadonlyMap<string,'passed'|'failed'|'blocked'>){
    return slots.size===outcomes.size&&[...slots.keys()].every(id=>{
      const outcome=outcomes.get(id);
      return (outcome==='passed'||outcome==='failed')&&items.has(id+'/observation')&&
        items.has(id+'/failed-viewport-png')===(outcome==='failed'&&budget.failureBytes>0);
    });
  }
  return {admit,complete};
}
