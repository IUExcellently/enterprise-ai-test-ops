import {createHash} from 'node:crypto';
import {parseAssetBytes} from '../assets/index.js';

const knownTypes=new Set(['FRAME','COMPONENT','COMPONENT_SET','INSTANCE','GROUP','TEXT','RECTANGLE']);
const layoutModes=new Set(['NONE','HORIZONTAL','VERTICAL','GRID']);
const geometry=['x','y','width','height'] as const;
const lengths=['paddingTop','paddingRight','paddingBottom','paddingLeft','itemSpacing','counterAxisSpacing','cornerRadius','strokeWeight'] as const;
const typography=['fontSize','fontWeight','lineHeightPx','letterSpacing'] as const;
const ids=/^\d{1,12}:\d{1,12}$/u;
const bad=():never=>{throw Error('figma-offline-reference-rejected');};
function record(x:unknown):Record<string,unknown>{
  if(!x||typeof x!=='object'||Array.isArray(x))return bad();
  return x as Record<string,unknown>;
}
function numeric<const T extends string>(obj:Record<string,unknown>,keys:readonly T[],allowNegative:ReadonlySet<string>=new Set()):Partial<Record<T,number>>{
  const out:Partial<Record<T,number>>={};
  for(const k of keys){
    const v=obj[k];if(v===undefined)continue;
    if(typeof v!=='number'||!Number.isFinite(v)||Math.abs(v)>1000000||(!allowNegative.has(k)&&v<0))return bad();
    out[k]=v;
  }
  return out;
}
interface NodeDraft{
  nodeId:string;parentId:string|null;type:string;layoutMode:string|null;
  bounds:Partial<Record<typeof geometry[number],number>>|null;
  dimensions:Partial<Record<typeof lengths[number],number>>;
  typography:Partial<Record<typeof typography[number],number>>;
  boundFields:string[];needsManualReview:boolean;
}
/** 兼容 Figma 文件节点的有限本地结构，不取网络、解析 CSS/JS、读取截图路径或批准参考/映射。 */
export function prepareOfflineFigmaNodes(bytes:Uint8Array,pin:{sourceDigest:string;fileKey:string;nodeId:string;revision:string}){
  if(!bytes.byteLength||bytes.byteLength>1024*1024||!/^[A-Za-z0-9_-]{3,128}$/u.test(pin.fileKey)||
    !ids.test(pin.nodeId)||!/^[A-Za-z0-9._-]{1,128}$/u.test(pin.revision)||
    'sha256:'+createHash('sha256').update(bytes).digest('hex')!==pin.sourceDigest)return bad();
  const parsed=parseAssetBytes(Buffer.from(bytes),'figma-nodes.json','json');
  if(!parsed.ok)return bad();
  const doc=record(parsed.value);
  if(doc.version!==pin.revision)return bad();
  const entry=record(record(doc.nodes)[pin.nodeId]);
  const seen=new Set<string>(),nodes:NodeDraft[]=[],omitted:{nodeId:string;reason:'unsupported-type'|'invisible'}[]=[];
  function walk(raw:unknown,parentId:string|null,depth:number){
    const o=record(raw),{id,type}=o;
    if(depth>12||seen.size>=256||typeof id!=='string'||!ids.test(id)||seen.has(id)||typeof type!=='string'||type.length>48||
       (depth===0&&id!==pin.nodeId))return bad();
    seen.add(id);
    if(!knownTypes.has(type)||o.visible===false){
      omitted.push({nodeId:id,reason:o.visible===false?'invisible':'unsupported-type'});return;
    }
    const bounds=o.absoluteBoundingBox==null?null:numeric(record(o.absoluteBoundingBox),geometry,new Set(['x','y']));
    if(bounds&&Object.keys(bounds).length!==4)return bad();
    let layoutMode:string|null=null;
    if(o.layoutMode!==undefined){
      if(typeof o.layoutMode!=='string'||!layoutModes.has(o.layoutMode))return bad();
      layoutMode=o.layoutMode;
    }
    const boundFields=o.boundVariables===undefined?[]:Object.keys(record(o.boundVariables)).sort();
    if(boundFields.length>64||boundFields.some(k=>!/^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(k)))return bad();
    nodes.push({nodeId:id,parentId,type,layoutMode,bounds,
      dimensions:numeric(o,lengths,new Set(['itemSpacing','counterAxisSpacing'])),
      typography:o.style===undefined?{}:numeric(record(o.style),typography,new Set(['letterSpacing'])),
      boundFields,needsManualReview:true});
    if(o.children!==undefined){
      if(!Array.isArray(o.children)||o.children.length>256)return bad();
      for(const child of o.children)walk(child,id,depth+1);
    }
  }
  walk(entry.document,null,0);
  return {version:1 as const,state:'draft' as const,source:{...pin,kind:'figma' as const},nodes,omitted,
    networkRequests:0 as const,referenceApproved:false as const,mappingApproved:false as const,
    unresolved:['bound-variables','design-to-browser-coordinate-space','rendered-fonts','image-export','compound-paint','component-properties']};
}
