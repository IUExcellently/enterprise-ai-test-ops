import type { BlackboxCheckpoint } from '../project-blackbox-graph/index.js';
import { prepareObservedBusinessMap } from './observed-business-map.js';

const actions = ['navigate', 'expand-disclosure', 'collapse-disclosure', 'choose-option', 'set-checked', 'fill-approved', 'clear', 'inspect'] as const;
type Action = typeof actions[number];
type Source = { edgeIndex:number; from:string; to:string; controlId:string; action:Action;
  observedChange:'route-changed'|'structure-changed'|'no-observed-change'; sourceDigest:string;
  change:{addedControls:string[];removedControls:string[];addedFacets:string[];removedFacets:string[]} };
const questions:Record<Action,string> = {
  navigate:'该入口应进入哪个业务页面？请确认目标页面的业务标识和可判定的成功条件。',
  'expand-disclosure':'展开后应显示哪些业务信息？请确认可见内容与允许保留的上下文。',
  'collapse-disclosure':'收起后哪些内容应隐藏、哪些信息应保留？请给出验收标准。',
  'set-checked':'请确认勾选操作与字段状态的业务预期。',
  'choose-option':'选择后哪些字段应该显隐或变为必填？请确认预期及校验规则，当前状态不代表正确行为。',
  'fill-approved':'使用已批准的合成查询样本后，独立的结果数量及顺序预期是什么？',
  clear:'清空合成查询后，原列表应如何恢复？',
  inspect:'该控件应在什么业务条件下出现？观察本身不能证明它可用或业务操作成功。',
};

/** 根据调用方已核对的图及显式归类准备待审业务问题；不读取页面、不产生可执行计划。 */
export function prepareObservedInteractionDrafts(checkpoint:BlackboxCheckpoint, artifactId:string, grouping:unknown){
  const map=prepareObservedBusinessMap(checkpoint,artifactId,grouping);
  const states=new Map(checkpoint.states.map(s=>[s.stateId,s]));
  const used=new Set<number>();
  const features=map.features.map(f=>{
    const sources:Source[]=[];
    for(const [edgeIndex,e] of checkpoint.edges.entries()){
      const from=states.get(e.from),to=states.get(e.to);
      if(!from||!to)throw Error('invalid-interaction-edge');
      const anchor=f.anchors.find(a=>a.stateId===e.from&&actions.some(op=>e.action===op+'-'+a.controlId));
      if(!anchor)continue;
      const action=actions.find(op=>e.action===op+'-'+anchor.controlId)!;
      sources.push({edgeIndex,from:e.from,to:e.to,controlId:anchor.controlId,action,sourceDigest:artifactId,
        observedChange:from.routeId!==to.routeId?'route-changed':e.from!==e.to?'structure-changed':'no-observed-change',
        change:{addedControls:to.controls.filter(x=>!from.controls.includes(x)),removedControls:from.controls.filter(x=>!to.controls.includes(x)),
          addedFacets:to.facets.filter(x=>!from.facets.includes(x)),removedFacets:from.facets.filter(x=>!to.facets.includes(x))}});
      used.add(edgeIndex);
    }
    return {moduleId:f.moduleId,featureId:f.featureId,businessMeaning:f.businessMeaning,
      candidates:sources.map(source=>({source,reviewQuestion:questions[source.action],expected:'unknown' as const,
        admission:'review-required' as const})),
      unmappedAnchors:f.anchors.filter(a=>!sources.some(s=>s.from===a.stateId&&s.controlId===a.controlId))};
  });
  return {version:1,kind:'observed-interaction-drafts',sourceDigest:artifactId,observationTrust:'unattested-import',features,
    observedEdges:checkpoint.edges.length,mappedEdges:used.size,unmappedEdgeIndices:checkpoint.edges.flatMap((_,i)=>used.has(i)?[]:[i]),
    formScenario:features.some(f=>f.candidates.some(c=>c.source.action==='choose-option'))?'selection-observation-review-only':'not-derived-no-validated-input-contract',totalSystemCoverage:'unknown',
    readyForFormalExecution:false,approval:'not-granted',executed:0,passed:0};
}
