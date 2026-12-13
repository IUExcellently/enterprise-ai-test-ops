// 调用方只装配已审核操作与普通合成功能数据；计划不接受地址、查询表达式或脚本。
type Scalar = string | number | boolean;
export interface ReadShape { readonly values: readonly Scalar[] }
export interface RegisteredReadOperation {
  readonly id:string; readonly input: ReadShape|null;
  readonly fields: Readonly<Record<string, ReadShape>>;
}
export interface ReadStep {
  readonly id:string; readonly operation:string; readonly needs:readonly string[];
  readonly argument:null|{readonly literal:Scalar}|{readonly from:string;readonly pointer:string};
  readonly expectStatus:number;
  readonly assertions:readonly {pointer:string;equals:Scalar}[];
}
export interface ReadWorkflow { readonly id:string; readonly steps:readonly ReadStep[] }
export type WorkflowReadTransport = (op:string,arg:Scalar|null)=>Promise<{status:number;body:unknown}>;
const bad=():never=>{throw new Error('受限只读工作流或操作登记不匹配');};
const ident=(s:unknown):s is string=>typeof s==='string'&&/^[a-z][a-z0-9-]{0,39}$/.test(s);
const pointer=(s:unknown):s is string=>typeof s==='string'&&/^(?:\/[A-Za-z][A-Za-z0-9_]{0,30}){1,4}$/.test(s)&&!s.split('/').some(k=>['prototype','constructor','__proto__'].includes(k));
const scalar=(v:unknown):v is Scalar=>typeof v==='boolean'||(typeof v==='number'&&Number.isSafeInteger(v))||(typeof v==='string'&&/^[a-zA-Z0-9_-]{1,48}$/.test(v));
const rec=(v:unknown):v is Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v);
function exact(v:unknown,keys:readonly string[]):boolean{return rec(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));}
function shape(v:ReadShape){
  if(!exact(v,['values'])||!Array.isArray(v.values)||!v.values.length||v.values.length>32||!v.values.every(scalar)
    ||v.values.some(x=>typeof x!==typeof v.values[0])||new Set(v.values).size!==v.values.length)bad();
}
function select(v:unknown,p:string):unknown {
  for(const k of p.slice(1).split('/')){if(!rec(v)||!Object.hasOwn(v,k))return undefined;v=v[k];}return v;
}
/** 预检先于第一笔调用；变量只在单次内存运行内存在，只能传给允许该有限值域的操作。 */
export function prepareBoundReadWorkflow(plan:ReadWorkflow,catalog:readonly RegisteredReadOperation[]){
  if(!exact(plan,['id','steps'])||!ident(plan.id)||!Array.isArray(plan.steps)||!plan.steps.length||plan.steps.length>12||
      !Array.isArray(catalog)||!catalog.length||catalog.length>32)bad();
  // 锁定普通数据副本，确保等待传输的同时外部修改不会改变已准入的计划。
  const workflow=plan.id;
  const steps:ReadStep[]=structuredClone([...plan.steps]);
  const ops = new Map<string,RegisteredReadOperation>();
  for(const o of structuredClone<RegisteredReadOperation[]>([...catalog])){
    if(!exact(o,['id','input','fields'])||!ident(o.id)||ops.has(o.id)||!rec(o.fields)||Object.keys(o.fields).length>32)bad();
    if(o.input!==null)shape(o.input);
    for(const [p,v] of Object.entries(o.fields)){if(!pointer(p))bad();shape(v);}
    ops.set(o.id,o);
  }
  const seen=new Map<string,RegisteredReadOperation>();
  for(const s of steps){
    const op=ops.get(s.operation);
    if(!op||!exact(s,['id','operation','needs','argument','expectStatus','assertions'])||!ident(s.id)||seen.has(s.id)||
      !Array.isArray(s.needs)||s.needs.length>12||new Set(s.needs).size!==s.needs.length||s.needs.some((n:string)=>!seen.has(n))||
      !Number.isInteger(s.expectStatus)||s.expectStatus<200||s.expectStatus>599||!Array.isArray(s.assertions)||!s.assertions.length||s.assertions.length>16||
      s.assertions.some((a:ReadStep["assertions"][number])=>!exact(a,['pointer','equals'])||!pointer(a.pointer)||!op.fields[a.pointer]?.values.includes(a.equals)))return bad();
    if(op.input===null){if(s.argument!==null)bad();}
    else if(s.argument===null)return bad();
    else if('literal' in s.argument){if(!exact(s.argument,['literal'])||!op.input.values.includes(s.argument.literal))bad();}
    else {
      const arg=s.argument;
      if(!exact(arg,['from','pointer'])||!s.needs.includes(arg.from)||!pointer(arg.pointer))return bad();
      const source=seen.get(arg.from)?.fields[arg.pointer];
      if(!source||!source.values.every(x=>op.input!.values.includes(x)))bad();
    }
    seen.set(s.id,op);
  }
  return {workflow,steps,ops};
}

export async function runBoundReadWorkflow(plan:ReadWorkflow,catalog:readonly RegisteredReadOperation[],send:WorkflowReadTransport){
  const {workflow,steps,ops}=prepareBoundReadWorkflow(plan,catalog);
  const values=new Map<string,Map<string,Scalar>>();
  const results:{step:string;status:'Passed'|'Failed'|'Blocked'|'Error';assertions:number;passedAssertions:number}[]=[];
  let requests=0,transportStopped=false;
  for(const s of steps){
    const op=ops.get(s.operation)!;
    if(transportStopped||s.needs.some(n=>!values.has(n))){
      results.push({step:s.id,status:'Blocked',assertions:1+s.assertions.length,passedAssertions:0});continue;
    }
    const arg=s.argument===null?null:'literal' in s.argument?s.argument.literal:values.get(s.argument.from)?.get(s.argument.pointer);
    if(arg===undefined|| (op.input!==null&&(arg===null||!op.input.values.includes(arg)))){
      results.push({step:s.id,status:'Blocked',assertions:1+s.assertions.length,passedAssertions:0});continue;
    }
    let response;
    try{requests++;response=await send(op.id,arg);}catch{
      transportStopped=true;
      results.push({step:s.id,status:'Error',assertions:1+s.assertions.length,passedAssertions:0});continue;
    }
    const facts=new Map<string,Scalar>();
    for(const [p,field] of Object.entries(op.fields)){const v=select(response.body,p);if(scalar(v)&&field.values.includes(v))facts.set(p,v);}
    const assertions=1+s.assertions.length;
    const passedAssertions=Number(response.status===s.expectStatus)+s.assertions.filter(a=>facts.get(a.pointer)===a.equals).length;
    const status=assertions===passedAssertions?'Passed' as const:'Failed' as const;
    results.push({step:s.id,status,assertions,passedAssertions});
    if(status==='Passed')values.set(s.id,facts);
  }
  return {workflow,requests,results};
}
