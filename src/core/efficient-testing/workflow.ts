import {createHash} from 'node:crypto';
import {canonicalJson} from '../assets/digest.js';

const scope=['projectDigest','policyDigest','runtimeDigest','reviewerDigest'] as const;
const progress=['sourceDigest','oracleDigest','planDigest','scriptDigest','reviewDigest','admissionDigest','hostDigest','reportDigest'] as const;
const statuses=['not-submitted','submitted','unknown','recorded'] as const;
type Snapshot={version:1;dispatch:typeof statuses[number]} &
  Record<typeof scope[number],string> & Record<typeof progress[number],string|null>;
function invalid():never{throw new Error('工作流材料不一致或进度回退，请保留原记录并人工对账，禁止重放');}
function exact(value:unknown,keys:readonly string[]):Record<string,unknown>{
  if(!value||typeof value!=='object'||Object.getPrototypeOf(value)!==Object.prototype||
    Reflect.ownKeys(value).length!==keys.length||!keys.every(key=>{
      const desc=Object.getOwnPropertyDescriptor(value,key);
      return desc?.enumerable&&Object.hasOwn(desc,'value');
    }))return invalid();
  return value as Record<string,unknown>;
}
function read(value:unknown):Snapshot{
  const data=exact(value,['version','dispatch',...scope,...progress]);
  if(data.version!==1||!statuses.some(s=>s===data.dispatch))return invalid();
  for(const key of [...scope,...progress]){
    const field=data[key];
    if(field===null&&progress.some(k=>k===key))continue;
    if(typeof field!=='string'||!/^sha256:[0-9a-f]{64}$/u.test(field))return invalid();
  }
  const snapshot={...data} as Snapshot;
  let gap=false;
  for(const key of progress){
    if(snapshot[key]===null)gap=true;
    else if(gap)return invalid();
  }
  if((snapshot.planDigest===null)!==(snapshot.scriptDigest===null)||
    (snapshot.sourceDigest!==null&&snapshot.sourceDigest===snapshot.oracleDigest)||
    (snapshot.dispatch!=='not-submitted'&&!snapshot.hostDigest)||
    (snapshot.reportDigest!==null&&snapshot.dispatch!=='recorded'))return invalid();
  return snapshot;
}
function route(s:Snapshot){
  if(s.dispatch==='unknown'||s.dispatch==='submitted')return ['blocked','reconcile-submission'] as const;
  if(s.dispatch==='recorded')return s.reportDigest?
    ['user-action','verify-native-report-and-gate'] as const:['blocked','read-native-report'] as const;
  if(!s.sourceDigest)return ['planning','index-source'] as const;
  if(!s.oracleDigest)return ['user-action','bind-independent-oracle'] as const;
  if(!s.planDigest)return ['planning','compile-web'] as const;
  if(!s.reviewDigest)return ['planning','preflight-web-v2'] as const;
  if(!s.admissionDigest)return ['user-action','request-independent-admission'] as const;
  if(!s.hostDigest)return ['blocked','check-protected-host'] as const;
  return ['blocked','verify-admission-and-host'] as const;
}
function describe(snapshot:Snapshot){
  const [state,nextAction]=route(snapshot);
  const snapshotDigest='sha256:'+createHash('sha256').update('workflow:v1\0'+canonicalJson(snapshot)).digest('hex');
  return {state,nextAction,snapshot,snapshotDigest,executionAuthorized:false as const,
    evidenceAuthorized:false as const,dispatchAllowed:false as const,replayAllowed:false as const};
}
/** 仅提示材料缺口。摘要不是审签、隔离或门禁证明；派发状态必须由宿主与原生账本另行核对。 */
export function prepareWorkflow(input:unknown,prior?:unknown){
  const current=read(input);
  if(prior!==undefined){
    const saved=exact(prior,['state','nextAction','snapshot','snapshotDigest','executionAuthorized',
      'evidenceAuthorized','dispatchAllowed','replayAllowed']);
    const old=read(saved.snapshot);
    for(const [key,value] of Object.entries(describe(old)))if(key!=='snapshot'&&saved[key]!==value)return invalid();
    for(const key of [...scope,...progress])if(old[key]!==null&&old[key]!==current[key])return invalid();
    if((old.dispatch==='unknown'&&current.dispatch==='submitted')||
      (old.dispatch==='recorded'&&current.dispatch!=='recorded')||
      (old.dispatch!=='not-submitted'&&current.dispatch==='not-submitted'))return invalid();
  }
  return describe(current);
}
