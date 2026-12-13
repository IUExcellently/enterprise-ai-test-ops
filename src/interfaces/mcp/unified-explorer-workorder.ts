import {createHash,randomUUID} from 'node:crypto';
import {withFixedDocument} from '../../adapters/playwright/synthetic-fixed-document.js';
import {createUnifiedSession} from './unified-explorer-session.js';

const css='section{display:none} main:has(#expedite:checked) section{display:block}';
const html='<!doctype html><html lang="zh"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\';style-src \'sha256-'+createHash('sha256').update(css).digest('base64')+'\';form-action \'none\';base-uri \'none\'"><style>'+css+'</style><main><h1>合成工单列表</h1><ul><li><details><summary>工单甲</summary><nav aria-label="面包屑">列表 / 工单甲</nav><label><input type="checkbox" id="expedite">加急</label><section><label>说明<textarea required maxlength="24"></textarea></label></section><label>件数<input type="number" min="1" max="8" readonly></label><label>日期<input type="date" disabled></label></details></li></ul></main>';
export const workorderBytes=()=>Buffer.from(html);
const fields=['candidateId'] as const;
type Ticket={candidateId:string};
async function run(signal:AbortSignal,advance:(frame:Frame,signal:AbortSignal)=>Promise<Ticket|undefined>){
  const bounded=AbortSignal.any([signal,AbortSignal.timeout(45000)]),sessionId=randomUUID();
  return withFixedDocument(Buffer.from(html),bounded,async(page,_version,_viewport,boundary)=>{
    const summary=page.locator('summary').filter({hasText:'工单甲'}),crumb=page.getByRole('navigation',{name:'面包屑'}),box=page.getByRole('checkbox',{name:'加急',includeHidden:true}),note=page.getByLabel('说明');
    const transitions:Frame['transitions']=[];
    let previous:string|undefined,action:string|undefined;
    for(let generation=0;generation<=4;generation++){
      boundary();
      const detail=await crumb.isVisible(),conditional=await note.isVisible();
      const state=detail?(conditional?'detail-expedited':'detail'):'list';
      const observationId=randomUUID();
      if(previous&&action)transitions.push({from:previous,to:observationId,action});
      const labels=!detail?['查看工单甲']:['返回列表',conditional?'取消加急':'标记加急'];
      const candidates=(generation===4?[]:labels).map(label=>({label,ticket:{candidateId:randomUUID()}}));
      const observed=detail?{breadcrumb:await crumb.innerText(),noteVisible:conditional,noteRequired:await note.getAttribute('required')!==null,maxLength:await note.getAttribute('maxlength'),min:await page.getByLabel('件数').getAttribute('min'),max:await page.getByLabel('件数').getAttribute('max'),readOnly:await page.getByLabel('件数').getAttribute('readonly')!==null,dateDisabled:await page.getByLabel('日期').isDisabled()}:null;
      const chosen=await advance({sessionId,targetId:'synthetic-workorder',stateId:state,observationId,generation,remaining:4-generation,observed,candidates,transitions:[...transitions]},bounded);
      if(generation===4)return;
      const entry=candidates.find(c=>c.ticket.candidateId===chosen?.candidateId);
      if(!entry||detail!==await crumb.isVisible()||conditional!==await note.isVisible())throw Error('lab-stale-observation');
      boundary();if(['查看工单甲','返回列表'].includes(entry.label))await summary.click();else await box.setChecked(!conditional);
      previous=observationId;action=entry.label;
    }
  });
}
interface Frame {sessionId:string;targetId:string;stateId:string;observationId:string;generation:number;remaining:number;observed:null|{breadcrumb:string;noteVisible:boolean;noteRequired:boolean;maxLength:string|null;min:string|null;max:string|null;readOnly:boolean;dateDisabled:boolean};candidates:{label:string;ticket:Ticket}[];transitions:{from:string;to:string;action:string}[]}
export const createWorkorderSession=()=>createUnifiedSession<Ticket,Frame>({observe:'observe_candidates',choose:'choose_candidate',fields,tickets:f=>f.candidates.map(c=>c.ticket),run});
