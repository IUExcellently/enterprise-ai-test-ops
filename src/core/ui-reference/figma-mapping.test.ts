import {expect,it} from 'vitest';
import {canonicalJson} from '../assets/index.js';
import {digestTableBytes} from '../table-intake/review.js';
import {prepareOfflineFigmaReference} from './figma-offline.js';
import {proposeOfflineNodeMappings,selectOfflineMappingDraft} from './figma-mapping.js';
const bytes=Buffer.from(JSON.stringify({version:'v3',nodes:{'1:2':{document:{id:'1:2',type:'INSTANCE',name:'保存',componentId:'1:4',paddingLeft:8,layoutMode:'HORIZONTAL',fills:[{type:'SOLID',color:{r:0,g:0.5,b:1}}]}}}}));
const source={fileKey:'sample',nodeId:'1:2',revision:'v3',sourceDigest:digestTableBytes(bytes)};
const context={render:{browser:'synthetic',width:768,height:1024,dpr:1,language:'zh',state:'ready',dataRevision:'1',fontRevision:'1',motion:'reduce' as const,scrollX:0,scrollY:0},page:'users',scenario:'normal',theme:'light',scale:1};
const scope={page:'users',state:'ready',renderDigest:digestTableBytes(Buffer.from(canonicalJson(context))),elements:['main','panel'].map(id=>({id,role:'button',section:id,accessibleName:'保存'}))};
it('离线实例及实色转换；同名元素保留歧义，选定草案不能复用原签署',()=>{
  const draft=prepareOfflineFigmaReference(bytes,source,context),m=proposeOfflineNodeMappings(bytes,source,scope);
  expect(m.converted[0]).toMatchObject({solidFill:[0,0.5,1,1],componentId:'1:4',layoutIntent:'row',status:'ambiguous',candidates:['main','panel']});
  const input={...draft,source,scope,mappingDigest:m.mappingDigest,selections:[{nodeId:'1:2',elementId:'panel'}]};
  const picked=selectOfflineMappingDraft(input);
  expect(picked.reference.targets[0]?.actualId).toBe('panel');expect(picked.review.state).toBe('draft');
  expect(picked.referenceDigest).not.toBe(draft.referenceDigest);expect(draft.reference.targets[0]?.mapping).toBe('unmapped');
  expect(()=>selectOfflineMappingDraft({...input,scope:{...scope,elements:scope.elements.slice(0,1)}})).toThrow();
  expect(()=>selectOfflineMappingDraft({...input,selections:[{nodeId:'1:2',elementId:'other'}]})).toThrow();
});
