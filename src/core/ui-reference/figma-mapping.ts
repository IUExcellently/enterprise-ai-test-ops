import {canonicalJson,parseAssetBytes} from '../assets/index.js';
import {digestTableBytes} from '../table-intake/review.js';
import {projectFigmaDesignValues} from './figma-properties.js';
import {prepareOfflineFigmaNodes} from './figma-offline.js';
import {digestUiFidelityReference, type UiFidelityReference} from './fidelity.js';
type Pin=Parameters<typeof prepareOfflineFigmaNodes>[1];
type Element={id:string;role:string;accessibleName:string;section:string};
type Scope={page:string;state:string;renderDigest:string;elements:readonly Element[]};
const safe=(x:unknown):x is string=>typeof x==='string'&&x.length>0&&x.length<=128&&!Array.from(x).some(c=>c.charCodeAt(0)<32||c.charCodeAt(0)===127);
const hash=(v:unknown)=>digestTableBytes(Buffer.from(canonicalJson(v)));
const fail=():never=>{throw Error('figma-mapping-rejected');};
const isObj=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const read=(v:unknown):Record<string,unknown>=>isObj(v)?v:fail();
const rgb=(v:unknown)=>{
  if(!isObj(v)||v.type!=='SOLID'||v.visible===false||v.blendMode&&v.blendMode!=='NORMAL'||v.boundVariables||!isObj(v.color))return null;
  const channels=[v.color.r,v.color.g,v.color.b,v.opacity??1];
  if(!channels.every(n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1))return null;
  return channels as number[];
};
/** 使用已钉扎离线节点与经授权提供的页面元素摘要生成候选，不抓取页面/设计数据或自动批准。 */
export function proposeOfflineNodeMappings(bytes:Buffer,pin:Pin,scope:Scope){
  const draft=prepareOfflineFigmaNodes(bytes,pin);
  if(!scope||Object.keys(scope).sort().join(',')!=='elements,page,renderDigest,state'||!safe(scope.page)||!safe(scope.state)||!/^sha256:[0-9a-f]{64}$/u.test(scope.renderDigest)||!Array.isArray(scope.elements)||scope.elements.length>512)return fail();
  const elemIds=new Set<string>();
  const elements:readonly Element[]=scope.elements as readonly Element[];
  for(const e of elements){
    if(!e||Object.keys(e).sort().join(',')!=='accessibleName,id,role,section'||![e.id,e.role,e.accessibleName,e.section].every(safe)||elemIds.has(e.id))return fail();elemIds.add(e.id);
  }
  const doc=parseAssetBytes(bytes,'nodes.json','json');if(!doc.ok)return fail();
  const root=read(read(read(read(doc.value).nodes)[pin.nodeId]).document);
  const supported=new Set(draft.nodes.map(n=>n.nodeId));
  const converted:{nodeId:string;name:string|null;componentId:string|null;layoutIntent:string|null;solidFill:number[]|null;aliasFields:string[];candidates:string[];status:'unmapped'|'ambiguous'|'candidate';needsReview:true}[]=[];
  const designValues:{nodeId:string;parentId:string|null;properties:ReturnType<typeof projectFigmaDesignValues>}[]=[];
  function walk(n:Record<string,unknown>,parentId:string|null){
    if(typeof n.id!=='string'||!supported.has(n.id))return;
    const name=safe(n.name)?n.name:null, componentId=typeof n.componentId==='string'&&/^\d{1,12}:\d{1,12}$/u.test(n.componentId)?n.componentId:null;
    const candidates=elements.filter(e=>e.accessibleName===name).map(e=>e.id).sort();
    const aliasFields=isObj(n.boundVariables)?Object.keys(n.boundVariables).sort():[];
    const solidFill=!aliasFields.includes('fills')&&Array.isArray(n.fills)&&n.fills.length===1?rgb(n.fills[0]):null;
    designValues.push({nodeId:n.id,parentId,properties:projectFigmaDesignValues(n)});
    converted.push({nodeId:n.id,name,componentId,layoutIntent:n.layoutMode==='HORIZONTAL'?'row':n.layoutMode==='VERTICAL'?'column':n.layoutMode==='GRID'?'grid':null,
      solidFill,aliasFields,candidates,status:candidates.length>1?'ambiguous':candidates.length?'candidate':'unmapped',needsReview:true});
    if(Array.isArray(n.children))for(const child of n.children)walk(read(child),n.id);
  }
  walk(root,null);
  const contextDigest=hash({page:scope.page,state:scope.state,renderDigest:scope.renderDigest,elements:[...elements].sort((a,b)=>a.id<b.id?-1:1)});
  return {version:1 as const,source:pin,contextDigest,mappingDigest:hash([pin,contextDigest,converted]),converted,designValues,designValuesDigest:hash([pin,contextDigest,designValues]),approved:false as const,formalGate:false as const};
}
/** 将人工选定的候选写入新的待签参考（不是审核签名）；沿用原参考签署与比较，不回写原资产。 */
export function selectOfflineMappingDraft(input:{
  reference:UiFidelityReference;original:Buffer;source:Pin;scope:Scope;referenceDigest:string;
  mappingDigest:string;selections:readonly {nodeId:string;elementId:string}[];
}){
  const r=input.reference;
  if(r.kind!=='figma'||r.sourceId!==input.source.fileKey+'/'+input.source.nodeId||r.sourceDigest!==input.source.sourceDigest||
    r.revision!==input.source.revision||r.context.page!==input.scope.page||r.context.render.state!==input.scope.state||
    hash(r.context)!==input.scope.renderDigest||digestUiFidelityReference(r,input.original)!==input.referenceDigest||
    !Array.isArray(input.selections)||!input.selections.length||input.selections.length>256)return fail();
  const mapping=proposeOfflineNodeMappings(input.original,input.source,input.scope);
  if(mapping.mappingDigest!==input.mappingDigest)return fail();
  const copy=structuredClone(r),seen=new Set<string>(),actual=new Set<string>();
  for(const {nodeId,elementId} of input.selections as readonly {nodeId:string;elementId:string}[]){
    const node=mapping.converted.find(n=>n.nodeId===nodeId),target=copy.targets.find(t=>t.component===nodeId);
    if(!target||target.mapping==='reviewed-exact'||!node?.candidates.includes(elementId)||seen.has(nodeId)||actual.has(elementId))return fail();
    seen.add(nodeId);actual.add(elementId);target.actualId=elementId;target.mapping='reviewed-exact';
  }
  // 在待签参考身份里绑定整个候选集及页面上下文；原签署不能移用。
  copy.id='figma-map-'+mapping.mappingDigest.slice(7);
  return {state:'draft' as const,review:{state:'draft' as const},mappingDigest:mapping.mappingDigest,reference:copy,
    referenceDigest:digestUiFidelityReference(copy,input.original),approved:false as const};
}
