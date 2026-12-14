import {setTimeout as pause} from 'node:timers/promises';
import type {Page} from 'playwright-core';
import {compileEfficientWeb, type EfficientWebTarget} from '../../core/generation/efficient-web.js';

/** 仅由受信宿主注入。导航由宿主执行已批准的精确路由；响应仅核对本轮已观测的唯一 GET，不得另发请求。 */
export interface EfficientWebBridge {
  navigate?:(path:string,signal:AbortSignal)=>Promise<void>;
  responseStatus?:(path:string,signal:AbortSignal)=>Promise<number>;
}

// 桥仍由宿主负责取消和进程清理。超时后仅标记未知，不能重发。
async function bounded<T>(task:Promise<T>,signal:AbortSignal):Promise<T>{
  let stop!:()=>void;
  const cancelled=new Promise<never>((_,reject)=>{
    stop=()=>reject(Error('bridge-cancelled'));
    if(signal.aborted)stop();
    else signal.addEventListener('abort',stop,{once:true});
  });
  try{return await Promise.race([task,cancelled]);}
  finally{signal.removeEventListener('abort',stop);}
}

function locate(page:Page,target:EfficientWebTarget){
  if(target.by==='label')return page.getByLabel(target.name,{exact:true});
  if(target.by==='text')return page.getByText(target.name,{exact:true});
  return page.getByTestId(target.name);
}

/** 内部执行端口，不授予任何权限。调用前宿主须已隔离及核验页面、动作和采证范围，并负责信号取消时关闭会话。 */
export async function runEfficientWeb(page:Page,input:unknown,pinnedDigest:string,signal:AbortSignal,
  verifyBoundary:(page:Page)=>void,bridge:EfficientWebBridge={}){
  const {plan,planDigest}=compileEfficientWeb(input);
  if(planDigest!==pinnedDigest||typeof verifyBoundary!=='function'||
    plan.steps.some(s=>s.op==='navigate'&&typeof bridge.navigate!=='function'||
      s.op==='expect-response'&&typeof bridge.responseStatus!=='function'))throw Error('efficient-web-admission');
  const stop=AbortSignal.any([signal,AbortSignal.timeout(30000)]);
  const observed:boolean[]=[];
  let completed=0;
  const result=(status:'Passed'|'Failed'|'Unknown')=>({
    status,planDigest,completed,observed,remaining:plan.steps.length-completed,
    modelCalls:0 as const,formalReady:false as const,nativeRun:null,evidenceCount:0 as const,
    intervention:status==='Unknown'?'reconcile-before-retry':status==='Failed'?'review-failure':null,
  });
  stop.throwIfAborted();
  const ctx=page.context(),frame=page.mainFrame();
  let drift=false;
  const invalidate=()=>{drift=true;};
  ctx.on('page',invalidate);page.on('frameattached',invalidate);page.on('download',invalidate);
  try{
    for(const step of plan.steps){
      const deadline=performance.now()+2500;
      const budget=AbortSignal.any([stop,AbortSignal.timeout(2500)]);
      const guard=()=>{
        budget.throwIfAborted();
        const checked:unknown=verifyBoundary(page);
        if(checked!==undefined||drift||page.isClosed()||ctx.pages().length!==1||ctx.pages()[0]!==page||
          page.frames().length!==1||page.mainFrame()!==frame)throw Error('efficient-web-boundary');
        const timeout=Math.ceil(deadline-performance.now());
        if(timeout<1)throw Error('efficient-web-timeout');
        return timeout;
      };
      guard();
      let matched:boolean|undefined;
      if(step.op==='navigate'){
        await bounded(bridge.navigate!(step.path,budget),budget);
      }else if(step.op==='expect-response'){
        const status=await bounded(bridge.responseStatus!(step.path,budget),budget);
        if(!Number.isInteger(status)||status<100||status>599)throw Error('invalid-observation');
        matched=status===step.expected;
      }else{
        const control=locate(page,step.target);
        // 控件必须唯一存在。未找到不能作为隐藏或业务失败的依据。
        await control.waitFor({state:'attached',timeout:guard()});
        if(await control.count()!==1)throw Error('ambiguous-control');
        switch(step.op){
          case 'click': await control.click({timeout:guard()});break;
          case 'hover': await control.hover({timeout:guard()});break;
          case 'blur': await control.blur({timeout:guard()});break;
          case 'fill': await control.fill(step.value,{timeout:guard()});break;
          case 'select': await control.selectOption({label:step.value},{timeout:guard()});break;
          default:{
            // 只重复读取，不重放任何动作。状态变化期间保留有界等待窗口。
            for(;;){
              const timeout=guard();
              const actual=step.op==='expect-visible'?await control.isVisible():
                step.op==='expect-text'?await control.innerText({timeout}):await control.inputValue({timeout});
              if(await control.count()!==1)throw Error('ambiguous-observation');
              matched=actual===step.expected;
              if(matched||guard()<=150)break;
              await pause(40,undefined,{signal:budget});
            }
          }
        }
      }
      guard();
      completed++;
      if(matched!==undefined){
        observed.push(matched);
        if(!matched)return result('Failed');
      }
    }
    return result('Passed');
  }catch{
    return result('Unknown');
  }finally{
    ctx.off('page',invalidate);page.off('frameattached',invalidate);page.off('download',invalidate);
  }
}
