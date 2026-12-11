import {createHash} from 'node:crypto';
import {digestUiReference,type UiContext} from './index.js';

const pixels=['font-size','padding-left','padding-top','row-gap','column-gap','border-top-left-radius'] as const;
const colors=['color','background-color'] as const;
type Px=typeof pixels[number];
type Color=typeof colors[number];
type Property=Px|Color|'display';
type Rule={property:Px;expected:number;tolerance:number}|{property:Color|'display';expected:string};
export interface StyleBaseline {
  version:1; referenceRevision:string; context:UiContext; scale:number;
  targets:{testId:string;rules:Rule[]}[];
}
interface View {width:number;height:number;dpr:number;scale:number;language:string;scrollX:number;scrollY:number}
type Query={testId:string;properties:Property[]};
interface Observation {
  view:View|null;
  targets:{testId:string;values:(number|string|null)[]|null;reason:'missing'|'ambiguous'|'unavailable'|null}[];
}
/** 只接受由调用方持有的可信页面；本模块没有页面导航、上传、写基准或启动浏览器能力。 */
export interface StylePage {
  evaluate(fn:(q:Query[])=>Observation,arg:Query[]):Promise<Observation>;
}
interface Surface {
  window:{innerWidth:number;innerHeight:number;devicePixelRatio:number;visualViewport:{scale:number}|null;
    scrollX:number;scrollY:number;top:unknown;getComputedStyle:(el:unknown)=>{getPropertyValue:(p:string)=>string}};
  document:{compatMode:string;readyState:string;documentElement:{lang:string};
    querySelectorAll:(s:string)=>ArrayLike<unknown>};
}
const display=/^(none|block|inline|inline-block|flex|inline-flex|grid|inline-grid|contents|table|table-row|table-cell|list-item)$/;
const color=/^rgb\((?:0|[1-9]\d{0,2}), (?:0|[1-9]\d{0,2}), (?:0|[1-9]\d{0,2})\)$/;
function styleValue(p:Property,v:unknown):boolean {
  if((pixels as readonly string[]).includes(p)) return typeof v==='number' && Number.isFinite(v) && v>=0;
  if(typeof v!=='string' || v.length>24)return false;
  if(p==='display')return display.test(v);
  return (colors as readonly string[]).includes(p) && color.test(v) && v.match(/\d+/g)!.every(x=>Number(x)<=255);
}
function queries(b:StyleBaseline):Query[]{
  if(!b || b.version!==1 || typeof b.referenceRevision!=='string' || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/.test(b.referenceRevision) ||
    !Number.isFinite(b.scale) || b.scale<=0 || !Array.isArray(b.targets) || !b.targets.length || b.targets.length>128)throw Error('样式基准无效');
  const ids=new Set<string>();
  return b.targets.map(t=>{
    if(typeof t.testId!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(t.testId)||ids.has(t.testId)||!Array.isArray(t.rules)||!t.rules.length||t.rules.length>9)throw Error('目标标识无效或重复');
    ids.add(t.testId);
    const props=new Set<Property>();
    for(const r of t.rules){
      if(!styleValue(r.property,r.expected)||props.has(r.property))throw Error('样式规则或值不受支持');
      if(typeof r.expected==='number' && (!('tolerance' in r)||!Number.isFinite(r.tolerance)||r.tolerance<0))throw Error('数值容差无效');
      if(typeof r.expected!=='number' && 'tolerance' in r)throw Error('类别比较不接受容差');
      props.add(r.property);
    }
    return {testId:t.testId,properties:[...props]};
  });
}
/** 独立批准应来自调用方；本函数只生成语义摘要。复用几何契约的渲染条件规范化。 */
export function digestStyleBaseline(b:StyleBaseline):string{
  queries(b);
  const zero={x:0,y:0,width:0,height:0};
  const contextDigest=digestUiReference({version:1,context:b.context,targets:[{id:'context',rect:zero,tolerance:zero}]});
  return createHash('sha256').update(JSON.stringify([1,b.referenceRevision,contextDigest,b.scale,
    b.targets.map(t=>[t.testId,t.rules.map(r=>[r.property,r.expected,'tolerance' in r?r.tolerance:null])])])).digest('hex');
}
// 固定浏览器函数，不捕获模块变量，不接受脚本文本、任意选择器或 CSS 自定义属性。
function sample(queries:Query[]):Observation {
  const {window:w,document:d}=globalThis as unknown as Surface;
  if(!d || w.top!==w || d.compatMode!=='CSS1Compat' || d.readyState==='loading' || !w.visualViewport)return {view:null,targets:[]};
  const view={width:w.innerWidth,height:w.innerHeight,dpr:w.devicePixelRatio,scale:w.visualViewport.scale,
    language:d.documentElement.lang,scrollX:w.scrollX,scrollY:w.scrollY};
  const targets:Observation['targets']=[];
  for(const q of queries){
    const nodes=d.querySelectorAll('[data-testid="'+q.testId+'"]');
    if(nodes.length!==1){targets.push({testId:q.testId,reason:nodes.length?'ambiguous':'missing',values:null});continue;}
    const style=w.getComputedStyle(nodes[0]);
    const values=q.properties.map(p=>{
      const v=style.getPropertyValue(p);
      if(p==='display')return /^(none|block|inline|inline-block|flex|inline-flex|grid|inline-grid|contents|table|table-row|table-cell|list-item)$/.test(v)?v:null;
      if(p==='color'||p==='background-color')return /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/.test(v)?v:null;
      return /^\d+(?:\.\d+)?px$/.test(v)?Number(v.slice(0,-2)):null;
    });
    targets.push({testId:q.testId,values,reason:null});
  }
  return {view,targets};
}
export interface StyleResult{
  status:'passed'|'failed'|'indeterminate';reasons:string[];
  differences:{testId:string;property:Property;expected:string|number;actual:string|number;delta:number|null}[];
}
/** 渲染实测值独立于调用方声明的浏览器、数据、字体和交互状态标签；两者均需吻合。 */
export async function compareRenderedStyles(page:StylePage,b:StyleBaseline,approvedDigest:string,context:UiContext):Promise<StyleResult>{
  const reasons:string[]=[],differences:StyleResult['differences']=[];
  try{
    const pinned=structuredClone(b);
    if(digestStyleBaseline(pinned)!==approvedDigest||digestStyleBaseline({...pinned,context})!==approvedDigest)return {status:'indeterminate',reasons:['审核摘要或宿主渲染条件不匹配'],differences:[]};
    const actual=await page.evaluate(sample,queries(pinned));
    const v=actual.view;
    if(!v||v.scale!==pinned.scale||(['width','height','dpr','language','scrollX','scrollY'] as const).some(k=>v[k]!==pinned.context[k]))return {status:'indeterminate',reasons:['实测页面渲染条件不匹配或不可用'],differences:[]};
    if(actual.targets.length!==pinned.targets.length)return {status:'indeterminate',reasons:['观测数量不符'],differences:[]};
    for(const [i,t] of pinned.targets.entries()){
      const a=actual.targets[i];
      if(!a||a.testId!==t.testId||a.reason!==null||!Array.isArray(a.values)||a.values.length!==t.rules.length){reasons.push(t.testId+'：目标缺失、不唯一或不可判定');continue;}
      for(const [j,r] of t.rules.entries()){
        const v=a.values[j];
        if(v==null||!styleValue(r.property,v)){reasons.push(t.testId+'/'+r.property+'：样式不支持');continue;}
        const delta=typeof v==='number'&&typeof r.expected==='number'?v-r.expected:null;
        if('tolerance' in r && delta!==null ? Math.abs(delta)>r.tolerance : v!==r.expected)
          differences.push({testId:t.testId,property:r.property,expected:r.expected,actual:v,delta});
      }
    }
  }catch{reasons.push('摘要、上下文或页面观测未通过核对');}
  return {status:differences.length?'failed':reasons.length?'indeterminate':'passed',differences,reasons};
}
