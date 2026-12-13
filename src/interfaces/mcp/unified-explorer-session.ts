function deferred(){let resolve!:()=>void;const promise=new Promise<void>(ok=>{resolve=ok;});return {promise,resolve};}
export function createUnifiedSession<T extends object,F extends {remaining:number}>(config:{
  observe:string; choose:string; fields:readonly (keyof T & string)[];
  tickets:(frame:F)=>readonly T[];
  run:(signal:AbortSignal,step:(frame:F,signal:AbortSignal)=>Promise<T|undefined>)=>Promise<unknown>;
}){
  const {fields}=config;
  const abort=new AbortController();
  let changed=deferred(),frame:F|undefined,release:((id:T)=>void)|undefined,started=false,failed=false;
  const close=()=>{abort.abort();changed.resolve();};
  const call=async(name:unknown,args:unknown)=>{
    if(abort.signal.aborted||failed)throw Error('lab-closed');
    if(!args||typeof args!=='object'||Array.isArray(args))throw Error('lab-invalid-arguments');
    if(name===config.observe){
      if(Object.keys(args).length)throw Error('lab-invalid-arguments');
      if(!started){
        started=true;
        void config.run(abort.signal,async(next,signal)=>{
          signal.throwIfAborted();frame=next;
          if(!next.remaining){changed.resolve();return;}
          return await new Promise<T>((ok,no)=>{
            const stop=()=>{release=undefined;no(Error('lab-closed'));};
            signal.addEventListener('abort',stop,{once:true});
            release=id=>{signal.removeEventListener('abort',stop);ok(id);};
            changed.resolve();
          });
        }).catch(()=>{failed=true;frame=undefined;changed.resolve();});
      }
    }else if(name===config.choose){
      if(Object.keys(args).length!==fields.length||!fields.every(k=>Object.hasOwn(args,k)))throw Error('lab-invalid-arguments');
      if(frame?.remaining===0)throw Error('lab-budget-exhausted');
      const ticket=frame && config.tickets(frame).find(t=>fields.every(k=>(args as T)[k]===t[k]));
      if(!release||!ticket||!fields.every(k=>(args as T)[k]===ticket[k]))throw Error('lab-stale-observation');
      const apply=release;release=undefined;frame=undefined;changed=deferred();apply(ticket);
    }else throw Error('lab-tool-not-permitted');
    await changed.promise;
    if(abort.signal.aborted||failed||!frame)throw Error('lab-session-unavailable');
    return frame;
  };
  return {call,close};
}
