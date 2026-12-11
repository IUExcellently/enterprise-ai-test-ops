import {expect,it} from 'vitest';
import {buildBlackboxGraph} from '../project-blackbox-graph/index.js';
import {prepareObservedBusinessMap} from './observed-business-map.js';
const base={routeId:'orders',roleId:'guest',viewportId:'pc',regions:['main'],controls:['status-filter'],facets:[]};
const {checkpoint}=buildBlackboxGraph({version:1,targetId:'fixture',maxStates:3,maxSteps:2,actions:['details'],
  observations:[base,{...base,controls:['close-drawer'],facets:['detail-open']}]});
const source='sha256:'+'a'.repeat(64);
const feature={featureId:'order-filter',moduleId:'order-management',anchors:[
  {stateId:checkpoint.states[0]?.stateId,controlId:'status-filter'}]};
it('保留业务归类、观察锚点、未覆盖与未知预期，不计执行或通过',()=>{
  const out=prepareObservedBusinessMap(checkpoint,source,{version:1,features:[feature]});
  expect(out).toMatchObject({observedStates:2,mappedStates:1,totalSystemCoverage:'unknown',executed:0,passed:0,
    unmappedObservedStates:[checkpoint.states[1]?.stateId],features:[{expectation:'unknown',approval:'not-granted',
      anchors:[{sourceDigest:source,basis:'unattested-observation'}]}]});
});
it.each([
  {...feature,anchors:[{stateId:checkpoint.states[0]?.stateId,controlId:'close-drawer'}]},
  {...feature,anchors:[...feature.anchors,...feature.anchors]},
  {...feature,expectation:'accepted'},
])('拒绝不在该状态的控件、重复锚点或越权声明',f=>{
  expect(()=>prepareObservedBusinessMap(checkpoint,source,{version:1,features:[f]})).toThrow();
});
