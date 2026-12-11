import {expect,it} from 'vitest';
import {buildBlackboxGraph} from '../project-blackbox-graph/index.js';
import {prepareObservationDrafts} from './observation-drafts.js';
const base={routeId:'catalog',roleId:'guest',viewportId:'mobile',regions:['main'],controls:['item'],facets:[]};
const {checkpoint}=buildBlackboxGraph({version:1,targetId:'fixture',maxStates:3,maxSteps:2,actions:['open'],
  observations:[base,{...base,controls:['back'],routeId:'detail'}]});
const digest='sha256:'+'a'.repeat(64);
const anchor={stateId:checkpoint.states[0]!.stateId,controlId:'item'};
const feature={moduleId:'catalog',featureId:'list',anchors:[anchor]};
function project(features:unknown[]){return prepareObservationDrafts(checkpoint,digest,{version:1,features});}
it('从真实存在的结构引用生成可审核问题，不把控件出现写成业务预期或已执行结果',()=>{
  expect(project([feature])).toMatchObject({cases:[{source:{...anchor,sourceDigest:digest,basis:'unattested-observation'},
    preconditions:{roleId:'guest',viewportId:'mobile'},status:'pending-review',expectation:{status:'unknown'},
    approval:'not-granted',execution:'not-run'}],readyForFormalExecution:false,executed:0,passed:0,
    unmappedObservedStates:[checkpoint.states[1]!.stateId]});
});
it('控件跨状态冒用、擅自声明业务预期均拒绝',()=>{
  expect(()=>project([{...feature,anchors:[{...anchor,controlId:'back'}]}])).toThrow();
  expect(()=>project([{...feature,expected:'pass'}])).toThrow();
});
it('空地图不补造草案；同一输入标识稳定，不同来源不共用标识',()=>{
  expect(project([]).cases).toEqual([]);
  expect(project([feature])).toEqual(project([feature]));
  expect(project([feature]).cases[0]!.caseId).not.toBe(prepareObservationDrafts(checkpoint,'sha256:'+'b'.repeat(64),
    {version:1,features:[feature]}).cases[0]!.caseId);
});
