import {withFixedDocument} from './synthetic-fixed-document.js';
import {createHash,randomUUID} from 'node:crypto';
import {personnelSearchFixtureBytes,personnelTarget} from './personnel-search-fixture.js';

const samples=['合成甲','无匹配',''] as const;
export interface PersonnelTicket {sessionId:string;targetId:string;stateId:string;observationId:string;candidateId:string;generation:number}
export interface PersonnelFrame {sessionId:string;targetId:string;stateId:string;observationId:string;generation:number;remaining:number;query:string;results:string[];candidates:{label:string;ticket:PersonnelTicket}[];transitions:{from:string;to:string;candidateId:string}[];browserVersion:string;viewport:{width:number;height:number;dpr:number};networkRequests:0;formal:false}
export async function runPersonnelSession(shutdown:AbortSignal,advance:(frame:PersonnelFrame,signal:AbortSignal)=>Promise<string|undefined>){
  if(process.platform!=='darwin')throw Error('lab-platform-unavailable');
  const signal=AbortSignal.any([shutdown,AbortSignal.timeout(45000)]),bytes=personnelSearchFixtureBytes(),sessionId=randomUUID();
  return withFixedDocument(bytes,signal,async(page,browserVersion,viewport,boundary)=>{
      const box=page.getByRole('searchbox',{name:'人员查询',exact:true}),list=page.getByRole('list',{name:'查询结果',exact:true});
      const snap=async()=>{
        signal.throwIfAborted();
        boundary();
        if(await box.count()!==1||!await box.isEditable()||!await box.isVisible()||await list.count()!==1||!await list.isVisible())throw Error('lab-observation-boundary');
        const query=await box.inputValue(),results=await list.getByRole('listitem').allTextContents();
        if(!samples.some(s=>s===query)||results.length>3||results.some(x=>!['合成甲','合成乙','合成丙'].includes(x)))throw Error('lab-observation-boundary');
        return {query,results,stateId:createHash('sha256').update(JSON.stringify([query,results])).digest('hex')};
      };
      let current=await snap(),observationId=randomUUID();
      const transitions:PersonnelFrame['transitions']=[];
      for(let generation=0;generation<=4;generation++){
        const remaining=4-generation;
        const candidates=(remaining?samples.filter(s=>s!==current.query):[]).map(value=>({value,label:value||'清空查询',ticket:{sessionId,targetId:personnelTarget,stateId:current.stateId,observationId,candidateId:randomUUID(),generation}}));
        const selected=await advance({...current,sessionId,targetId:personnelTarget,observationId,generation,remaining,candidates:candidates.map(({label,ticket})=>({label,ticket})),transitions:[...transitions],browserVersion,viewport,networkRequests:0,formal:false},signal);
        if(!remaining)return;
        signal.throwIfAborted();
        const match=candidates.find(c=>c.ticket.candidateId===selected);
        if(!match||(await snap()).stateId!==current.stateId)throw Error('lab-stale-observation');
        await box.fill(match.value);
        current=await snap();
        if(current.query!==match.value)throw Error('lab-transition-missing');
        const next=randomUUID();transitions.push({from:observationId,to:next,candidateId:match.ticket.candidateId});observationId=next;
      }
  });
}
