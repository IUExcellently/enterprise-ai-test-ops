import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {prepareOfflineFigmaNodes} from './figma-offline.js';

const doc={version:'v3',nodes:{'1:2':{document:{id:'1:2',type:'FRAME',layoutMode:'VERTICAL',
  absoluteBoundingBox:{x:91,y:72,width:120,height:44},paddingLeft:16,paddingRight:12,
  boundVariables:{paddingLeft:{type:'VARIABLE_ALIAS',id:'VariableID:1:2'}},children:[
    {id:'1:3',type:'COMPONENT',cornerRadius:8},{id:'1:4',type:'TEXT',style:{fontSize:14,fontWeight:600,lineHeightPx:20}},
    {id:'1:5',type:'VECTOR',script:'ignored'}, {id:'1:7',type:'RECTANGLE',visible:false}
  ]}}}};
function read(x:unknown,wrong?:string){
  const b=Buffer.from(JSON.stringify(x));
  return prepareOfflineFigmaNodes(b,{sourceDigest:'sha256:'+(wrong??createHash('sha256').update(b).digest('hex')),
    fileKey:'synthetic-design-v3',nodeId:'1:2',revision:'v3'});
}
it('本地转换保留框架、组件、排版和未解析变量，不批准映射或接触远程节点',()=>{
  const x=read(doc);
  expect(x).toMatchObject({state:'draft',referenceApproved:false,mappingApproved:false,networkRequests:0,omitted:[
    {nodeId:'1:5',reason:'unsupported-type'},{nodeId:'1:7',reason:'invisible'}]});
  expect(x.nodes[0]).toMatchObject({bounds:{x:91,width:120},layoutMode:'VERTICAL',boundFields:['paddingLeft']});
  expect(x.nodes[2]).toMatchObject({parentId:'1:2',typography:{fontSize:14,lineHeightPx:20}});
  expect(JSON.stringify(x)).not.toContain('ignored');
});
it('拒绝摘要、版本、节点身份和类型漂移，不把混合字体字符串作为数值',()=>{
  expect(()=>read(doc,'0'.repeat(64))).toThrow();
  expect(()=>read({...doc,version:'stale'})).toThrow();
  const mismatch=structuredClone(doc);mismatch.nodes['1:2'].document.id='2:1';
  expect(()=>read(mismatch)).toThrow();
  const badStyle={version:'v3',nodes:{'1:2':{document:{id:'1:2',type:'TEXT',style:{fontSize:'mixed'}}}}};
  expect(()=>read(badStyle)).toThrow();
});
it('离线节点转同一参考草案，不擅自映射或应用设计画布绝对坐标、未解析变量',async()=>{
  const {prepareOfflineFigmaReference}=await import('./figma-offline.js');
  const bytes=Buffer.from(JSON.stringify(doc)),pin=read(doc).source;
  const r=prepareOfflineFigmaReference(bytes,pin,{render:{browser:'synthetic',width:768,height:1024,dpr:1,language:'zh-CN',state:'ready',dataRevision:'v3',fontRevision:'unverified',motion:'reduce',scrollX:0,scrollY:0},page:'sample',scale:1,theme:'light',scenario:'ready'});
  expect(r.state).toBe('draft');expect(r.reference.targets.every(x=>x.mapping==='unmapped')).toBe(true);expect(r.excluded).toContain('1:2/paddingLeft');expect(r.reference.targets[0]?.rules.map(x=>x.metric)).toEqual(['padding-right']);expect(r.omitted.length).toBe(2);
});
