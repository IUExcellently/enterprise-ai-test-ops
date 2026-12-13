/** 可复用功能检查内核只认识已装配的操作标识，不能构造 URL、执行脚本或自行获得网络权限。 */
export interface TwoStepFunctionalContract {
  lookupOperation:string;detailOperation:string;lookupValuePointer:string;detailValuePointer:string;
  rejectedCodePointer:string;rejectedCode:string;acceptedStatus:number;rejectedStatus:number;detailStatus:number;
  minimum:number;maximum:number;
}
export interface FunctionalDataset {id:string;quantity:number}
export interface FunctionalResponse {status:number;body:unknown}
export interface FunctionalRowResult {dataset:string;search:'Passed'|'Failed';detail:'Passed'|'Failed'|'Blocked'|'Not Run';detailRequired:boolean}
function invalid():never {throw new Error('受限 API 功能契约无效');}
const safeName=/^[a-zA-Z][a-zA-Z0-9_-]{0,31}$/;
function pointerKey(pointer:string):string[]{
  if(typeof pointer!=='string'||!/^([/][A-Za-z][A-Za-z0-9_-]{0,31}){1,4}$/.test(pointer)) invalid();
  const keys=pointer.slice(1).split('/');
  if(keys.some(k=>['prototype','__proto__','constructor'].includes(k))) invalid();
  return keys;
}
function select(input:unknown,keys:string[]):unknown {
  let v=input;
  for(const key of keys){
    if(!v||typeof v!=='object'||Array.isArray(v)||!Object.hasOwn(v,key)) return undefined;
    v=(v as Record<string,unknown>)[key];
  }
  return v;
}
/** 专用传输仅接收两个精确操作和有限数量的复用变量；不传递响应全文到报告。 */
export async function runTwoStepFunctionalContract(contract:TwoStepFunctionalContract, data:readonly FunctionalDataset[],
  bindingAllowlist:ReadonlySet<string>, transport:(operation:string,input:string)=>Promise<FunctionalResponse>): Promise<FunctionalRowResult[]> {
  const c={...contract};
  const exact=['acceptedStatus','detailOperation','detailStatus','detailValuePointer','lookupOperation','lookupValuePointer','maximum','minimum','rejectedCode','rejectedCodePointer','rejectedStatus'];
  if(Object.keys(c).sort().join(',')!==exact.join(',') || typeof c.lookupOperation!=='string' || !safeName.test(c.lookupOperation) ||
    typeof c.detailOperation!=='string'||!safeName.test(c.detailOperation)||c.lookupOperation===c.detailOperation || typeof c.rejectedCode!=='string' ||
    !safeName.test(c.rejectedCode)|| !Number.isSafeInteger(c.minimum)||!Number.isSafeInteger(c.maximum)||c.minimum>c.maximum||
    ![c.acceptedStatus,c.detailStatus,c.rejectedStatus].every(x=>Number.isInteger(x)&&x>=100&&x<=599) ||
    c.acceptedStatus===c.rejectedStatus || !(bindingAllowlist instanceof Set) || !bindingAllowlist.size || bindingAllowlist.size>16) invalid();
  const bindings=new Set(bindingAllowlist);
  if([...bindings].some(k=>typeof k!=='string'||!safeName.test(k)))invalid();
  const lookupKeys=pointerKey(c.lookupValuePointer),detailKeys=pointerKey(c.detailValuePointer),codeKeys=pointerKey(c.rejectedCodePointer);
  if(!Array.isArray(data)||!data.length||data.length>8) invalid();
  const rows:FunctionalDataset[]=data.map((row:FunctionalDataset)=>{
    if(!row||typeof row!=='object'||Object.keys(row).sort().join(',')!=='id,quantity'||typeof row.id!=='string'||!safeName.test(row.id)||!Number.isSafeInteger(row.quantity)) invalid();
    return {id:row.id,quantity:row.quantity};
  });
  if(new Set(rows.map(r=>r.id)).size!==rows.length) invalid();
  const results:FunctionalRowResult[]=[];
  for(const row of rows){
    const required=row.quantity>=c.minimum && row.quantity<=c.maximum;
    const response=await transport(c.lookupOperation,row.id);
    const key=select(response.body,lookupKeys);
    const passed=required ? response.status===c.acceptedStatus && typeof key==='string' && bindings.has(key) :
      response.status===c.rejectedStatus && select(response.body,codeKeys)===c.rejectedCode;
    if(!passed || !required){
      results.push({dataset:row.id,search:passed?'Passed':'Failed',detail:required?'Blocked':'Not Run',detailRequired:required});
      continue;
    }
    const detail=await transport(c.detailOperation,key as string);
    const matches=detail.status===c.detailStatus && select(detail.body,detailKeys)===row.quantity;
    results.push({dataset:row.id,search:'Passed',detail:matches?'Passed':'Failed',detailRequired:required});
  }
  return results;
}
