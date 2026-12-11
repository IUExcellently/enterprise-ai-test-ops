import { createHash } from 'node:crypto';

/** 同一渲染条件下比较视口坐标，单位均为 CSS 像素。 */
export interface UiContext {
  width: number; height: number; dpr: number; language: string; state: string;
  browser: string; dataRevision: string; fontRevision: string; motion: string;
  scrollX: number; scrollY: number;
}
export interface UiRect { x: number; y: number; width: number; height: number }
export interface UiReference {
  version: 1; context: UiContext;
  targets: { id: string; rect: UiRect; tolerance: UiRect }[];
}
export interface UiActual {
  context: UiContext;
  targets: { id: string; rect: UiRect | null }[];
}
const axes = ['x','y','width','height'] as const;
const numbers = ['width','height','dpr','scrollX','scrollY'] as const;
const strings = ['language','state','browser','dataRevision','fontRevision','motion'] as const;
function contextKey(c: UiContext) {
  if (!c || numbers.some(k=>!Number.isFinite(c[k])) || c.width<=0 || c.height<=0 || c.dpr<=0 ||
    strings.some(k=>typeof c[k]!=='string' || !c[k].trim())) throw new Error('渲染条件无效');
  return [...numbers.map(k=>c[k]), ...strings.map(k=>c[k])];
}
function rect(r: UiRect, tolerance=false) {
  if(!r || axes.some(k=>!Number.isFinite(r[k]) || ((tolerance || k==='width' || k==='height') && r[k]<0))) throw new Error('矩形或容差无效');
  return axes.map(k=>r[k]);
}
function ids(list: {id:string}[]) {
  if(!Array.isArray(list) || list.length>2000 || list.some(t=>!t || typeof t.id!=='string' || !t.id.trim()) || new Set(list.map(t=>t.id)).size!==list.length) throw new Error('目标无效或定位不唯一');
}
/** 审核时对语义字段冻结；不能把当场算出的摘要当作独立审批记录。 */
export function digestUiReference(ref: UiReference) {
  if(ref.version!==1 || !ref.targets.length) throw new Error('基准为空或版本不支持');
  ids(ref.targets);
  const payload=[1,contextKey(ref.context),ref.targets.map(t=>[t.id,rect(t.rect),rect(t.tolerance,true)])];
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}
export interface UiDifference { id:string; axis: keyof UiRect; expected:number; actual:number; tolerance:number }
export interface UiComparison { status:'passed'|'failed'|'indeterminate'; differences:UiDifference[]; reasons:string[] }
/** 已知差异和不可判定原因分别保留；两者并存时已知失败优先，均不能放行。 */
export function compareUiReference(ref: UiReference, actual: UiActual, approvedDigest:string): UiComparison {
  const differences:UiDifference[]=[], reasons:string[]=[];
  try {
    if(digestUiReference(ref)!==approvedDigest) throw new Error('基准未匹配独立审核摘要');
    if(JSON.stringify(contextKey(ref.context))!==JSON.stringify(contextKey(actual.context))) throw new Error('渲染条件不匹配');
    ids(actual.targets);
    const lookup=new Map(actual.targets.map(t=>[t.id,t.rect]));
    for(const t of ref.targets){
      const observed=lookup.get(t.id);
      if(!observed) {reasons.push(t.id+'：缺少可判定的观测'); continue;}
      try {rect(observed);} catch {reasons.push(t.id+'：坐标无效'); continue;}
      for(const axis of axes) if(Math.abs(observed[axis]-t.rect[axis])>t.tolerance[axis]) differences.push({id:t.id,axis,expected:t.rect[axis],actual:observed[axis],tolerance:t.tolerance[axis]});
    }
  } catch(e) {reasons.push(e instanceof Error?e.message:'输入无效');}
  return {status:differences.length?'failed':reasons.length?'indeterminate':'passed',differences,reasons};
}
