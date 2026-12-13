import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../../core/assets/parse.js';
import { prepareBoundReadWorkflow, runBoundReadWorkflow, type ReadWorkflow, type RegisteredReadOperation } from '../../core/generation/bound-read-workflow.js';
import { createIndependentReadTransport } from './independent-read.js';

const reject = (): never => { throw new Error('独立只读操作目录或计划不符合约束'); };
function exact(v:unknown,...keys:string[]):v is Record<string,unknown>{
  return !!v && typeof v==='object' && !Array.isArray(v) && Object.keys(v).length===keys.length && keys.every(k=>Object.hasOwn(v,k));
}
function document(source:Uint8Array) {
  if (!(source instanceof Uint8Array) || !source.length || source.length>32768) return reject();
  const bytes=Buffer.from(source), parsed=parseAssetBytes(bytes,'独立只读资产','json');
  if (!parsed.ok) return reject();
  return {value:parsed.value,digest:'sha256:'+createHash('sha256').update(bytes).digest('hex')};
}
function compile(catalogBytes:Uint8Array,planBytes:Uint8Array) {
  const cat=document(catalogBytes), p=document(planBytes), c=cat.value, plan=p.value as ReadWorkflow;
  if (!exact(c,'version','id','operations') || c.version!==1 || typeof c.id!=='string' ||
      !/^[a-z][a-z0-9-]{0,39}$/u.test(c.id) || /\s/u.test(c.id) || !Array.isArray(c.operations) ||
      c.operations.length<1 || c.operations.length>32) return reject();
  const definitions:RegisteredReadOperation[]=[], paths=new Set<string>();
  const byArgument=new Map<string,string>(), bound:{id:string;path:string;method:'GET'}[]=[];
  for (const entry of c.operations) {
    if (!exact(entry,'id','input','fields','routes') || !Array.isArray(entry.routes)) return reject();
    const definition={id:entry.id,input:entry.input,fields:entry.fields} as RegisteredReadOperation;
    definitions.push(definition);
    const args=definition.input===null?[null]:definition.input?.values;
    if (!Array.isArray(args) || !args.length || args.length>32 || entry.routes.length!==args.length) return reject();
    const remaining=new Set<unknown>(args);
    for (const route of entry.routes) {
      if (!exact(route,'argument','path') || !remaining.delete(route.argument) || typeof route.path!=='string' ||
        route.path.length>256 || !/^\/(?:[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*)$/u.test(route.path) ||
        /\s/u.test(route.path) || paths.has(route.path) || bound.length>=64) return reject();
      const id='route-'+bound.length;
      paths.add(route.path); byArgument.set(JSON.stringify([entry.id,route.argument]),id);
      bound.push({id,method:'GET',path:route.path});
    }
  }
  const {steps}=prepareBoundReadWorkflow(plan,definitions);
  return {plan,definitions,bound,byArgument,summary:{id:c.id,catalogDigest:cat.digest,planDigest:p.digest,
    stepIds:steps.map(s=>s.id),stepExpectations:steps.map(s=>({id:s.id,assertions:1+s.assertions.length})),maxRequests:steps.length}};
}

/** 操作目录只有有限静态路由，不含服务响应；预期在单独计划原件中，两个原件分别绑定。 */
export function prepareIndependentWorkflow(catalogBytes:Uint8Array,planBytes:Uint8Array) {
  return compile(catalogBytes,planBytes).summary;
}
/** 仅受信宿主提供连接参数；不建站、不签发许可、不读取文件，也无写操作或重试。 */
export async function runIndependentWorkflow(catalogBytes:Uint8Array,planBytes:Uint8Array,host:{origin:string;caPem?:string;timeoutMs?:number;signal?:AbortSignal}) {
  const x=compile(catalogBytes,planBytes), signal=host.signal;
  signal?.throwIfAborted();
  const timeoutMs=host.timeoutMs??5000;
  if(!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>5000) return reject();
  const transport=createIndependentReadTransport({origin:host.origin,operations:x.bound,maxRequests:x.summary.maxRequests,
    timeoutMs,maxBytes:8192,...(signal?{signal}:{}),...(host.caPem===undefined?{}:{caPem:host.caPem})});
  const observed=await runBoundReadWorkflow(x.plan,x.definitions,async(op,arg)=>{
    const key=x.byArgument.get(JSON.stringify([op,arg]));
    if(!key) return reject();
    signal?.throwIfAborted();
    const result=await transport.read(key);
    return {status:result.status,body:result.json};
  });
  signal?.throwIfAborted();
  return observed;
}
