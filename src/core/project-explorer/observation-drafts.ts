import {createHash} from 'node:crypto';
import type {BlackboxCheckpoint} from '../project-blackbox-graph/index.js';
import {prepareObservedBusinessMap} from './observed-business-map.js';

/** 仅把已由调用方核验摘要的状态图转换成待审核用例；声明的控件 ID 不证明控件类型或可交互性。 */
export function prepareObservationDrafts(checkpoint:BlackboxCheckpoint,artifactId:string,input:unknown){
  const map=prepareObservedBusinessMap(checkpoint,artifactId,input);
  const states=new Map(checkpoint.states.map(s=>[s.stateId,s]));
  const cases=map.features.flatMap(feature=>feature.anchors.map(anchor=>{
    const state=states.get(anchor.stateId)!;
    const id=createHash('sha256').update(JSON.stringify([artifactId,feature.featureId,anchor.stateId,anchor.controlId])).digest('hex');
    return {
      caseId:'draft-'+id,moduleId:feature.moduleId,featureId:feature.featureId,
      title:'核对 '+state.routeId+' 中的 '+anchor.controlId+' 控件',
      preconditions:{targetId:checkpoint.targetId,roleId:state.roleId,viewportId:state.viewportId,stateId:state.stateId},
      source:{...anchor,scope:'structural-reference-only' as const},
      steps:[{action:'在同角色和视口的已审核状态下，核对页面上是否出现该控件。',controlId:anchor.controlId}],
      expectation:{status:'unknown' as const,question:'该角色在这个状态下是否应看到此控件？请补充独立的业务依据。'},
      status:'pending-review' as const,approval:'not-granted' as const,execution:'not-run' as const,
    };
  }));
  return {version:1,sourceDigest:artifactId,cases,observedStates:map.observedStates,mappedStates:map.mappedStates,
    unmappedObservedStates:map.unmappedObservedStates,totalSystemCoverage:'unknown' as const,
    readyForFormalExecution:false as const,executed:0,passed:0};
}
