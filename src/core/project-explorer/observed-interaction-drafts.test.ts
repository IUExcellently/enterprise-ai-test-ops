import {it,expect} from 'vitest';
import {buildBlackboxGraph} from '../project-blackbox-graph/index.js';
import {prepareObservedInteractionDrafts} from './observed-interaction-drafts.js';
const base={routeId:'home',roleId:'guest',viewportId:'pc',controls:['c-1','c-2'],regions:[],facets:[]};
const detail={...base,routeId:'detail'},open={...detail,facets:['opened']};
const {checkpoint}=buildBlackboxGraph({version:1,targetId:'fixture',maxStates:4,maxSteps:6,
  observations:[base,detail,open,detail,detail,detail,detail],
  actions:['navigate-c-1','expand-disclosure-c-2','collapse-disclosure-c-2','inspect-c-2','navigate-c-1','submit-c-2']});
const [home,page,expanded]=checkpoint.states;
const feature={moduleId:'orders',featureId:'details',anchors:[
  {stateId:home!.stateId,controlId:'c-1'},{stateId:page!.stateId,controlId:'c-2'},
  {stateId:expanded!.stateId,controlId:'c-2'}]};
const source='sha256:'+'a'.repeat(64);
it('观察边及源状态控件共同约束业务草案；展开收起独立、检查不虚构状态改变',()=>{
  const r=prepareObservedInteractionDrafts(checkpoint,source,{version:1,features:[feature]});
  expect(r).toMatchObject({observedEdges:6,mappedEdges:4,unmappedEdgeIndices:[4,5],executed:0,passed:0,readyForFormalExecution:false});
  const candidates=r.features[0]!.candidates;
  expect(candidates.map(x=>[x.source.action,x.source.observedChange])).toEqual([
    ['navigate','route-changed'],['expand-disclosure','structure-changed'],['collapse-disclosure','structure-changed'],['inspect','no-observed-change']]);
  expect(candidates.every(x=>x.expected==='unknown'&&x.source.sourceDigest===source&&x.reviewQuestion.length>0)).toBe(true);
});
it('拒绝伪造预期；没有匹配动作的控件不生成表单或其他业务用例',()=>{
  expect(()=>prepareObservedInteractionDrafts(checkpoint,source,{version:1,features:[{...feature,expected:'pass'}]})).toThrow();
  const r=prepareObservedInteractionDrafts(checkpoint,source,{version:1,features:[{...feature,anchors:[{stateId:home!.stateId,controlId:'c-2'}]}]});
  expect(r.features[0]!.candidates).toEqual([]);expect(r.features[0]!.unmappedAnchors).toHaveLength(1);
  expect(r.formScenario).toMatch(/not-derived/);
});
