import {runBoundedOptionSession,type SessionFrame,type SessionTicket} from '../../adapters/playwright/synthetic-bounded-option.js';

const fields=['sessionId','targetId','stateId','observationId','controlId','optionId','generation'] as const;
export const boundedTools=[
  {name:'observe_option',description:'读取固定离线表单当前快照及可选项。',inputSchema:{type:'object',properties:{},additionalProperties:false}},
  {name:'choose_observed_option',description:'按最新票据选择原生选项；会话累计至多三步。',inputSchema:{type:'object',required:fields,properties:{...Object.fromEntries(fields.slice(0,-1).map(k=>[k,{type:'string',maxLength:96}])),generation:{type:'integer',minimum:0,maximum:2}},additionalProperties:false}},
];
function deferred(){let resolve!:()=>void;const promise=new Promise<void>(ok=>{resolve=ok;});return {promise,resolve};}
export function createBoundedSession(){
  const abort=new AbortController();
  let changed=deferred(),frame:SessionFrame|undefined,release:(()=>void)|undefined,started=false,failed=false;
  const close=()=>{abort.abort();changed.resolve();};
  const call=async(name:unknown,args:unknown)=>{
    if(abort.signal.aborted||failed)throw Error('lab-closed');
    if(!args||typeof args!=='object'||Array.isArray(args))throw Error('lab-invalid-arguments');
    if(name==='observe_option'){
      if(Object.keys(args).length)throw Error('lab-invalid-arguments');
      if(!started){
        started=true;
        void runBoundedOptionSession(abort.signal,async(next,signal)=>{
          signal.throwIfAborted();frame=next;
          if(!next.ticket){changed.resolve();return;}
          await new Promise<void>((ok,no)=>{
            const stop=()=>{release=undefined;no(Error('lab-closed'));};
            signal.addEventListener('abort',stop,{once:true});
            release=()=>{signal.removeEventListener('abort',stop);ok();};
            changed.resolve();
          });
        }).catch(()=>{failed=true;frame=undefined;changed.resolve();});
      }
    }else if(name==='choose_observed_option'){
      if(Object.keys(args).length!==fields.length||!fields.every(k=>Object.hasOwn(args,k)))throw Error('lab-invalid-arguments');
      if(frame?.remaining===0)throw Error('lab-budget-exhausted');
      const ticket=frame?.ticket;
      if(!release||!ticket||!fields.every(k=>(args as SessionTicket)[k]===ticket[k]))throw Error('lab-stale-observation');
      const apply=release;release=undefined;frame=undefined;changed=deferred();apply();
    }else throw Error('lab-tool-not-permitted');
    await changed.promise;
    if(abort.signal.aborted||failed||!frame)throw Error('lab-session-unavailable');
    return frame;
  };
  return {call,close};
}
