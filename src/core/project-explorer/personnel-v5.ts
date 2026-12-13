/** 仅面向已打包的合成人员目录。公开标签是常量，不解释为选择器。 */
export type PersonnelOperation={stepId:string;kind:'fill-approved'|'clear';label:string;fromText:string;text:string};
export type AssertionValue=boolean|string|number|string[];
export type PersonnelPredicate='input-text'|'item-count'|'ordered-items';
const names=['合成甲','合成乙','合成丙'],tokens=['','合成甲','无匹配'];
const fail=():never=>{throw Error('personnel-v5-invalid');};
const object=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:fail();
const exact=(r:Record<string,unknown>,keys:string[])=>Object.keys(r).length===keys.length&&keys.every(k=>Object.hasOwn(r,k));
export function validAssertionValue(kind:unknown,v:unknown):v is AssertionValue{
  if(kind==='checked'||kind==='readonly'||kind==='visible'||kind==='enabled'||kind==='required')return typeof v==='boolean';
  if(kind==='input-text')return typeof v==='string'&&tokens.includes(v);
  if(kind==='item-count')return typeof v==='number'&&Number.isSafeInteger(v)&&v>=0&&v<=3;
  return kind==='ordered-items'&&Array.isArray(v)&&v.length<=3&&v.every(x=>typeof x==='string'&&names.includes(x));
}
export const sameAssertionValue=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
export function parsePersonnelOperations(plan:unknown,ids:readonly string[]):PersonnelOperation[]{
  const p=object(plan),ops=p.operations,aa=p.assertions,kinds=['input-text','item-count','ordered-items'];
  if(p.version!==5||p.targetId!=='synthetic-personnel-search'||!Array.isArray(ops)||ops.length!==3||ids.length!==3||new Set(ids).size!==3||
    !Array.isArray(aa)||aa.length!==9||!Number.isSafeInteger(p.maxOperations)||Number(p.maxOperations)<12)return fail();
  const seen=new Set<string>();
  return ops.map((raw,i)=>{
    const o=object(raw),from=tokens[i]!,text=tokens[(i+1)%3]!,id=ids[i]!,kind=i===2?'clear':'fill-approved';
    if(!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u.test(id)||!exact(o,['kind','stepId','label','fromText','text'])||
      o.kind!==kind||o.stepId!==id||o.label!=='人员查询'||o.fromText!==from||o.text!==text)return fail();
    for(const [j,k] of kinds.entries()){
      const a=object(aa[i*3+j]);
      if(!exact(a,['id','stepId','kind','label','expected'])||a.stepId!==id||a.kind!==k||
        a.label!==(k==='input-text'?'人员查询':'查询结果')||!validAssertionValue(k,a.expected)||
        typeof a.id!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/u.test(a.id)||seen.has(a.id))return fail();
      seen.add(a.id);
    }
    return {kind,stepId:id,label:'人员查询',fromText:from,text};
  });
}
