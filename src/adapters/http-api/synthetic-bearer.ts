import {createIndependentReadTransport} from './independent-read.js';

export interface SyntheticBearerBinding {
  readonly origin:string;readonly taskId:string;readonly secretRef:string;readonly operation:'auth-status';
}
export type SyntheticBearerResolver=(binding:Readonly<SyntheticBearerBinding>)=>unknown;
export const syntheticBearerOperation=Object.freeze({id:'auth-status',method:'GET',path:'/synthetic/auth-status',response:'json'} as const);

/** 宿主以已审引用查找绑定当前任务和目标的临时合成材料。适配器不读取环境变量、模型输入或文件。 */
export interface SyntheticBearerOptions {
  origin:string;caPem:string;taskId:string;secretRef:string;signal?:AbortSignal;timeoutMs?:number;
}
export function prepareSyntheticBearerScope(options:SyntheticBearerOptions){
  const {origin,caPem,taskId,secretRef,signal}=options,timeoutMs=options.timeoutMs??5000;
  if(!/^https:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}$/u.test(origin)||
      typeof taskId!=='string'||typeof secretRef!=='string'||/[\r\n]/u.test(taskId+secretRef)||
      !/^[A-Za-z0-9_-]{1,96}$/u.test(taskId)||!/^synthetic-ref-[a-z0-9-]{1,48}$/u.test(secretRef)||
      !Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>5000)throw Error('synthetic-bearer:scope');
  createIndependentReadTransport({origin,caPem,operations:[syntheticBearerOperation],maxRequests:1,maxBytes:512,
    timeoutMs,...(signal?{signal}:{})});
  return Object.freeze({origin,taskId,secretRef,operation:syntheticBearerOperation.id});
}
export async function readSyntheticBearer(options:SyntheticBearerOptions,resolve:SyntheticBearerResolver){
  const binding=prepareSyntheticBearerScope(options);
  const {origin,caPem,signal}=options,timeoutMs=options.timeoutMs??5000;
  if(typeof resolve!=='function')throw Error('synthetic-bearer:scope');
  const transport=createIndependentReadTransport({origin,caPem,operations:[syntheticBearerOperation],maxRequests:1,maxBytes:512,
    timeoutMs,...(signal?{signal}:{})},{origin,operation:'auth-status',syntheticBearer:()=>resolve(binding)});
  const r=await transport.read('auth-status');
  return {status:r.status,accepted:(r.json as {accepted:boolean}).accepted};
}
