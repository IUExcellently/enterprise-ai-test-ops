import {createHash,randomUUID} from 'node:crypto';
import {readWidgetInventory} from '../../adapters/playwright/explorer-widget-inventory.js';
import {inspectNativeControls} from '../../adapters/playwright/explorer-native-controls.js';
import {accessFormBytes,bookingFormBytes,nativePolicies,type NativeTarget} from '../../adapters/playwright/explorer-native-fixtures.js';
import {withFixedDocument} from '../../adapters/playwright/synthetic-fixed-document.js';
import {workorderBytes} from './unified-explorer-workorder.js';
import {createUnifiedSession} from './unified-explorer-session.js';
type Snapshot=Awaited<ReturnType<typeof inspectNativeControls>>;
type Ticket={candidateId:string};
type Frame={target:NativeTarget;stateId:string;observationId:string;generation:number;remaining:number;formal:false;networkRequests:0;observation:{fields:Snapshot['fields'];widgets:Awaited<ReturnType<typeof readWidgetInventory>>};candidates:(Ticket & {controlId:string;action:string;label:string;sessionId:string;targetId:string;stateId:string;observationId:string;generation:number;authorization:string;risk:string;remaining:number})[]};
const key=(s:Snapshot)=>createHash('sha256').update(JSON.stringify([s.fields,s.candidates])).digest('hex');
export function createNativeFormSession(target:NativeTarget){
  return createUnifiedSession<Ticket,Frame>({observe:'observe_candidates',choose:'choose_candidate',fields:['candidateId'],tickets:f=>f.candidates,run:async(signal,advance)=>{
    const bounded=AbortSignal.any([signal,AbortSignal.timeout(45000)]),sessionId=randomUUID();
    return withFixedDocument(target==='access-form'?accessFormBytes():target==='booking-form'?bookingFormBytes():workorderBytes(),bounded,async(page,_v,_p,boundary)=>{
      for(let generation=0;generation<=8;generation++){
        boundary();const s=await inspectNativeControls(page,nativePolicies[target]),stateId=key(s),observationId=randomUUID(),remaining=8-generation;
        const candidates=(remaining?s.candidates:[]).map(c=>({controlId:c.controlId,action:c.action,label:c.label,candidateId:randomUUID(),sessionId,targetId:target,stateId,observationId,generation,remaining,authorization:'fixed-synthetic-only',risk:'bounded-local'}));
        const chosen=await advance({target,stateId,observationId,generation,remaining,formal:false,networkRequests:0,observation:{fields:s.fields,widgets:await readWidgetInventory(page)},candidates},bounded);
        if(!remaining)return;
        const i=candidates.findIndex(c=>c.candidateId===chosen?.candidateId);
        const fresh=await inspectNativeControls(page,nativePolicies[target]);
        if(i<0||key(fresh)!==stateId)throw Error('lab-stale-observation');
        boundary();await fresh.apply(fresh.candidates[i]!);boundary();
      }
    });
  }});
}
