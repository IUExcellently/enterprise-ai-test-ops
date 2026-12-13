/** V6 使用包内有限能力目录。调用方必须从执行器可信资产取目录，不能使用计划提交者附带的目录。 */
export type NativeCapability =
  | {kind:'select';options:readonly string[]}
  | {kind:'list';items:readonly string[]}
  | {kind:'checkbox'}
  | {kind:'text';tokens:readonly string[]};
export type CapabilityCatalog = Readonly<Record<string,NativeCapability>>;
export type NativeStep =
  | {kind:'select-option';stepId:string;label:string;fromOption:string;option:string}
  | {kind:'set-checked';stepId:string;label:string;fromChecked:boolean;checked:boolean}
  | {kind:'fill-approved'|'clear';stepId:string;label:string;fromText:string;text:string};
const reject=(reason:string):never=>{throw Error('bounded-v6-'+reason);};
const obj=(v:unknown):Record<string,unknown>=>v!==null&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:reject('shape');
const exact=(v:Record<string,unknown>,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=(v:unknown):v is string=>typeof v==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,95}$/u.test(v);
export function parseBoundedV6(plan:unknown,ids:readonly string[],catalog:CapabilityCatalog):NativeStep[]{
  const p=obj(plan),ops=p.operations,aa=p.assertions;
  if(p.version!==6||!Array.isArray(ops)||!Array.isArray(aa)||ids.length<1||ids.length>32||ops.length!==ids.length||
    aa.length<1||aa.length>64||!ids.every(id)||ids.length!==new Set(ids).size||!Number.isSafeInteger(p.maxOperations)||
    Number(p.maxOperations)<ops.length+aa.length||Number(p.maxOperations)>128)return reject('budget-or-steps');
  const capability=(label:unknown)=>{
    if(typeof label!=='string'||!Object.hasOwn(catalog,label))return reject('unknown-control');
    return catalog[label]!;
  };
  const covered=new Set<string>(),names=new Set<string>(),predicates=new Set<string>();
  let last=-1;
  for(const value of aa){
    const a=obj(value),c=capability(a.label),i=ids.indexOf(String(a.stepId));
    if(!exact(a,['id','stepId','label','kind','expected'])||!id(a.id)||names.has(a.id)||!id(a.stepId)||i<0||i<last||
      !((typeof a.expected==='boolean'&&(['visible','enabled','required'].includes(String(a.kind))||
        (a.kind==='checked'&&c.kind==='checkbox')||(a.kind==='readonly'&&c.kind==='text')))||
        (a.kind==='input-text'&&c.kind==='text'&&typeof a.expected==='string'&&c.tokens.includes(a.expected))||
        (a.kind==='item-count'&&c.kind==='list'&&typeof a.expected==='number'&&Number.isSafeInteger(a.expected)&&a.expected>=0&&a.expected<=c.items.length)||
        (a.kind==='ordered-items'&&c.kind==='list'&&Array.isArray(a.expected)&&a.expected.length<=c.items.length&&new Set(a.expected).size===a.expected.length&&a.expected.every((v:unknown)=>typeof v==='string'&&c.items.includes(v)))))return reject('assertion');
    const key=JSON.stringify([a.stepId,a.label,a.kind]);if(predicates.has(key))return reject('duplicate');
    predicates.add(key);covered.add(a.stepId);names.add(a.id);last=i;
  }
  if(covered.size!==ids.length)return reject('unobserved-step');
  const state=new Map<string,string|boolean>();
  return ops.map((value,i)=>{
    const o=obj(value),c=capability(o.label),label=String(o.label),stepId=ids[i]!;
    if(o.stepId!==stepId)return reject('step');
    let from:string|boolean,to:string|boolean,result:NativeStep;
    if(c.kind==='checkbox'&&o.kind==='set-checked'&&exact(o,['stepId','kind','label','fromChecked','checked'])&&
      typeof o.fromChecked==='boolean'&&typeof o.checked==='boolean'){
      from=o.fromChecked;to=o.checked; result={stepId,label,kind:o.kind,fromChecked:from,checked:to};
    }else if(c.kind==='select'&&o.kind==='select-option'&&exact(o,['stepId','kind','label','fromOption','option'])&&
      typeof o.fromOption==='string'&&typeof o.option==='string'&&c.options.includes(o.fromOption)&&c.options.includes(o.option)){
      from=o.fromOption;to=o.option;result={stepId,label,kind:o.kind,fromOption:from,option:to};
    }else if(c.kind==='text'&&(o.kind==='fill-approved'||o.kind==='clear')&&exact(o,['stepId','kind','label','fromText','text'])&&
      typeof o.fromText==='string'&&typeof o.text==='string'&&c.tokens.includes(o.fromText)&&c.tokens.includes(o.text)&&
      (o.kind==='clear'?o.text==='':o.text!=='')){
      from=o.fromText;to=o.text;result={stepId,label,kind:o.kind,fromText:from,text:to};
    }else return reject('operation');
    if(state.has(label)&&state.get(label)!==from)return reject('discontinuous');
    state.set(label,to);return result;
  });
}

/** 固定第一方准入清单；计划内不能声明数据来源、目标或注入新的可执行能力。 */
const profiles:Readonly<Record<string,CapabilityCatalog>>={
  'synthetic-training-session':{'参加方式':{kind:'select',options:['远程','到场']},'座位号':{kind:'text',tokens:[]}},
  'synthetic-personnel-search':{'人员查询':{kind:'text',tokens:['','合成甲','无匹配']},'查询结果':{kind:'list',items:['合成甲','合成乙','合成丙']}},
  'synthetic-room-booking':{'需要设备':{kind:'checkbox'},'设备说明':{kind:'text',tokens:['','投影']}}
};
export function parseReviewedV6(plan:unknown,ids:readonly string[]):NativeStep[]{
  const target=obj(plan).targetId;
  if(typeof target!=='string'||!Object.hasOwn(profiles,target))return reject('target');
  return parseBoundedV6(plan,ids,profiles[target]!);
}
