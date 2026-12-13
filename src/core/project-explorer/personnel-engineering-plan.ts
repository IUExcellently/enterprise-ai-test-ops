/** 独立的固定夹具工程计划，不扩展阶段 E 或旧正式运行协议。 */
export const personnelEngineeringTemplate={
  schema:'personnel-engineering-plan/v1',target:'synthetic-personnel-search',
  evidence:'synthetic-list-observation',operations:[
    {stepId:'matching',action:'fill-approved',token:'合成甲',expectedItems:['合成甲']},
    {stepId:'no-matches',action:'fill-approved',token:'无匹配',expectedItems:[]},
    {stepId:'restore-list',action:'clear',token:'',expectedItems:['合成甲','合成乙','合成丙']}
  ]
} as const;

type Operation=typeof personnelEngineeringTemplate.operations[number];
const original=JSON.stringify(personnelEngineeringTemplate);
function exact(value:unknown,template:unknown):boolean{
  if(template===null||typeof template!=='object')return value===template;
  if(!value||typeof value!=='object'||Array.isArray(value)!==Array.isArray(template))return false;
  if(Array.isArray(template))return Array.isArray(value)&&value.length===template.length&&template.every((t,i)=>exact(value[i],t));
  const sorted=Object.keys(template).sort(), keys=Object.keys(value).sort();
  return sorted.length===keys.length&&sorted.every((k,i)=>k===keys[i]&&exact((value as Record<string,unknown>)[k],(template as Record<string,unknown>)[k]));
}
/** 仅接受不可执行 JSON 和完整闭集；额外字段、改动预期、任意文字均拒绝。 */
export function parsePersonnelEngineeringPlan(bytes:Uint8Array):readonly Operation[]{
  if(!(bytes instanceof Uint8Array)||bytes.length===0||bytes.length>4096)throw Error('personnel-plan-size');
  const t:unknown=JSON.parse(Buffer.from(bytes).toString('utf8'));
  const approved=JSON.parse(original) as typeof personnelEngineeringTemplate;
  if(!exact(t,approved))throw Error('personnel-plan-shape');
  return approved.operations;
}
