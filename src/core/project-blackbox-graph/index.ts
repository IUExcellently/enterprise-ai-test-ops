import {createHash} from 'node:crypto';
import {canonicalJson} from '../assets/digest.js';

function invalid(): never { throw new Error('invalid-blackbox-state-graph'); }
function record(x:unknown,keys:string):Record<string,unknown>{
  if(!x||typeof x!=='object'||Array.isArray(x)||Object.keys(x).sort().join(' ')!==keys)return invalid();
  return x as Record<string,unknown>;
}
function limit(x:unknown,min:number,max:number):number{
  if(typeof x!=='number'||!Number.isSafeInteger(x)||x<min||x>max)return invalid();
  return x;
}
function list(x:unknown,min:number,max:number):unknown[]{
  if(!Array.isArray(x)||x.length<min||x.length>max||Object.keys(x).length!==x.length)return invalid();
  return x as unknown[];
}
function id(x:unknown):string{
  if(typeof x!=='string'||x.length>64||!(/^[a-zA-Z][a-zA-Z0-9_-]*$/u.test(x)))return invalid();
  return x;
}
function ids(x:unknown):string[]{
  const v=list(x,0,32).map(id).sort();
  if(new Set(v).size!==v.length)return invalid();
  return v;
}
function hash(namespace:string,v:unknown):string{
  return 'sha256:'+createHash('sha256').update(namespace+'\0'+canonicalJson(v)).digest('hex');
}
/** 仅接受调用者预先归一化的业务标识。不得传入 DOM、输入值、随机节点 ID 或 Cookie。 */
function normalized(x:unknown){
  const r=record(x,'controls facets regions roleId routeId viewportId');
  return {routeId:id(r.routeId),roleId:id(r.roleId),viewportId:id(r.viewportId),regions:ids(r.regions),facets:ids(r.facets),controls:ids(r.controls)};
}
type State=ReturnType<typeof normalized>&{stateId:string};
type Edge={from:string;action:string;to:string};
export interface BlackboxCheckpoint {
  version:1;kind:'blackbox-state-checkpoint';targetId:string;maxStates:number;maxSteps:number;
  states:State[];edges:Edge[];currentStateId:string;authorization:'not-inherited';formal:false;
}
function view(checkpoint:BlackboxCheckpoint){
  return {digest:hash('blackbox-checkpoint-v1',checkpoint),checkpoint};
}
/** 仅描述报告给本层的观察，不确认观察方、审批、动作副作用或业务验收结果。 */
export function buildBlackboxGraph(input:unknown){
  const r=record(input,'actions maxStates maxSteps observations targetId version');
  if(r.version!==1)return invalid();
  const targetId=id(r.targetId),maxStates=limit(r.maxStates,1,64),maxSteps=limit(r.maxSteps,0,128);
  const observations=list(r.observations,1,maxSteps+1),actions=list(r.actions,observations.length-1,observations.length-1).map(id);
  const states=new Map<string,State>(),edges:Edge[]=[];
  let currentStateId='';
  for(const [i,v] of observations.entries()){
    const n=normalized(v),stateId=hash('blackbox-state-v1',{targetId,...n});
    if(!states.has(stateId)){
      if(states.size>=maxStates)throw new Error('blackbox-state-budget');
      states.set(stateId,{stateId,...n});
    }
    if(i>0)edges.push({from:currentStateId,action:actions[i-1]!,to:stateId});
    currentStateId=stateId;
  }
  return view({version:1,kind:'blackbox-state-checkpoint',targetId,maxStates,maxSteps,
    states:[...states.values()],edges,currentStateId,authorization:'not-inherited',formal:false});
}
function digestId(x:unknown):string{
  if(typeof x!=='string'||x.length!==71||!/^sha256:[a-f0-9]{64}$/u.test(x))return invalid();
  return x;
}
/** 恢复只重放已记录的连续路径；预期摘要须由调用方独立持有。不会恢复或授予操作权限。 */
export function resumeBlackboxGraph(input:unknown,expectedDigest:string){
  const c=record(input,'authorization currentStateId edges formal kind maxStates maxSteps states targetId version');
  if(c.kind!=='blackbox-state-checkpoint'||c.authorization!=='not-inherited'||c.formal!==false||c.version!==1)return invalid();
  const targetId=id(c.targetId),maxStates=limit(c.maxStates,1,64),maxSteps=limit(c.maxSteps,0,128);
  const states=list(c.states,1,maxStates).map(v=>{
    const {stateId,...rest}=record(v,'controls facets regions roleId routeId stateId viewportId');
    const n=normalized(rest);
    if(stateId!==hash('blackbox-state-v1',{targetId,...n}))return invalid();
    // 检查持久化的数组确实已规范化，避免原始字节变化被静默接受。
    if(canonicalJson(n)!==canonicalJson(rest))return invalid();
    return {stateId:digestId(stateId),...n};
  });
  const byId=new Map(states.map(s=>[s.stateId,s]));
  const edges=list(c.edges,0,maxSteps).map(v=>{
    const x=record(v,'action from to');
    return {from:digestId(x.from),action:id(x.action),to:digestId(x.to)};
  });
  const observations=[states[0]!];
  for(const e of edges){
    const next=byId.get(e.to);
    if(e.from!==observations.at(-1)!.stateId||!next)return invalid();
    observations.push(next);
  }
  const rebuilt=buildBlackboxGraph({version:1,targetId,maxStates,maxSteps,actions:edges.map(e=>e.action),
    observations:observations.map(({stateId:_id,...rest})=>rest)});
  if(rebuilt.checkpoint.currentStateId!==c.currentStateId||expectedDigest!==rebuilt.digest||
    hash('blackbox-checkpoint-v1',{...rebuilt.checkpoint,states,edges})!==rebuilt.digest)return invalid();
  return rebuilt;
}
/** 新观察由调用者独立取得并获准，本函数只追加事实，不进行 I/O 或重复动作。 */
export function appendBlackboxObservation(input:unknown,expectedDigest:string,action:unknown,observation:unknown){
  const {checkpoint:c}=resumeBlackboxGraph(input,expectedDigest);
  if(c.edges.length>=c.maxSteps)throw new Error('blackbox-step-budget');
  const byId=new Map(c.states.map(({stateId,...rest})=>[stateId,rest]));
  return buildBlackboxGraph({version:1,targetId:c.targetId,maxStates:c.maxStates,maxSteps:c.maxSteps,
    observations:[byId.get(c.states[0]!.stateId),...c.edges.map(e=>byId.get(e.to)),observation],
    actions:[...c.edges.map(e=>e.action),action]});
}
