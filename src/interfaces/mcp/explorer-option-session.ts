import {runSyntheticLoopbackObservation,type LoopbackOptionTicket} from '../../adapters/playwright/synthetic-loopback-observation.js';

const keys=['sessionId','targetId','stateId','observationId','controlId','optionId'] as const;
const empty={type:'object',properties:{},additionalProperties:false};
export const optionTools=[
  {name:'observe_option',description:'只读取固定合成表单的当前状态和唯一允许的原生选项。',inputSchema:empty},
  {name:'choose_observed_option',description:'在同一合成会话中选择本次快照发现的选项，仅一次。',inputSchema:{type:'object',required:keys,properties:Object.fromEntries(keys.map(k=>[k,{type:'string',maxLength:96}])),additionalProperties:false}},
];
type Choice=Parameters<NonNullable<Parameters<typeof runSyntheticLoopbackObservation>[1]>>[0];
export function createOptionSession(){
  const abort=new AbortController();
  let pending:Choice|undefined,grant:((ticket:LoopbackOptionTicket)=>void)|undefined;
  let started:Promise<Awaited<ReturnType<typeof runSyntheticLoopbackObservation>>>|undefined;
  let resolveReady!:()=>void;
  const ready=new Promise<void>(ok=>{resolveReady=ok;});
  const close=()=>{abort.abort();resolveReady();};
  const call=async(name:unknown,args:unknown)=>{
    if(abort.signal.aborted)throw Error('lab-closed');
    if(!args||typeof args!=='object'||Array.isArray(args))throw Error('lab-invalid-arguments');
    if(name==='observe_option'){
      if(Object.keys(args).length)throw Error('lab-invalid-arguments');
      if(!started){
        started=runSyntheticLoopbackObservation(abort.signal,(proposal,signal)=>new Promise((resolve,reject)=>{
          signal.throwIfAborted();
          const stop=()=>{pending=undefined;grant=undefined;reject(Error('lab-session-ended'));};
          signal.addEventListener('abort',stop,{once:true});
          pending=proposal;grant=t=>{signal.removeEventListener('abort',stop);resolve(t);};resolveReady();
        }));
        void started.then(resolveReady,resolveReady);
      }
      await ready;
      if(!pending||!grant)throw Error('lab-option-unavailable');
      return {mode:'synthetic-lab',formal:false,executedTest:false,...pending};
    }
    if(name!=='choose_observed_option')throw Error('lab-tool-not-permitted');
    if(Object.keys(args).length!==keys.length||!keys.every(k=>Object.hasOwn(args,k)))throw Error('lab-invalid-arguments');
    const ticket=args as LoopbackOptionTicket;
    if(!pending||!grant||!keys.every(k=>ticket[k]===pending!.ticket[k]))throw Error('lab-stale-observation');
    const apply=grant;grant=undefined;pending=undefined;apply(ticket);
    const actual=await started;
    if(!actual)throw Error('lab-option-unavailable');
    return {mode:'synthetic-lab',formal:false,executedTest:false,...actual};
  };
  return {call,close};
}
