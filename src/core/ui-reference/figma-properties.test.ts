import {expect,it} from 'vitest';
import {proposeOfflineNodeMappings} from './figma-mapping.js';
import {digestTableBytes} from '../table-intake/review.js';
function run(extra:object){
  const bytes=Buffer.from(JSON.stringify({version:'v2',nodes:{'1:2':{document:{id:'1:2',type:'FRAME',children:[{type:'TEXT',id:'1:3',name:'Heading',...extra}]}}}}));
  return proposeOfflineNodeMappings(bytes,{fileKey:'demo',nodeId:'1:2',revision:'v2',sourceDigest:digestTableBytes(bytes)},
    {page:'page',state:'idle',renderDigest:'sha256:'+'d'.repeat(64),elements:[]});
}
it('保留节点层级、四角、字体意图、设计约束与单实色描边',()=>{
  const result=run({rectangleCornerRadii:[1,2,3,4],constraints:{horizontal:'SCALE'},opacity:0.8,
    style:{fontFamily:'Demo Sans',fontWeight:500},strokes:[{type:'SOLID',color:{r:1,g:0,b:0}}]});
  const row=result.designValues[1]!;
  expect(row.parentId).toBe('1:2');
  expect(row.properties.facts).toEqual(expect.arrayContaining([
    {field:'rectangleCornerRadii',value:[1,2,3,4],interpretation:'top-left-clockwise-design-units'},
    {field:'constraints.horizontal',value:'SCALE',interpretation:'design-constraint-not-css'},
    {field:'style.fontFamily',value:'Demo Sans',interpretation:'requested-font-not-loaded'},
    {field:'strokes',value:[1,0,0,1],interpretation:'solid-rgba-design'},
  ]));expect(result.approved).toBe(false);expect(row.properties.cssEquivalenceVerified).toBe(false);
});
it('变量回退不算设计实值，复杂属性以人工待查保留',()=>{
  const result=run({style:{fontWeight:500},boundVariables:{fontWeight:{type:'VARIABLE_ALIAS',id:'hidden'}},
    opacity:2,effects:[{type:'DROP_SHADOW'}],componentProperties:{},other:new Array(2).fill('private')});
  const {facts,manual}=result.designValues[1]!.properties;
  expect(facts.some(x=>x.field==='style.fontWeight')).toBe(false);
  expect(manual).toEqual(expect.arrayContaining(['style.fontWeight:variable','opacity:unsupported-value','effects:render-review','node:additional-properties']));
  expect(JSON.stringify(result.designValues)).not.toContain('private');
});
