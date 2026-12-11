import {expect,it} from 'vitest';
import {observeDynamicFixture,type DynamicFixturePermit} from './project-dynamic-observer.js';
const permit:DynamicFixturePermit={fixture:'market-memory-v1',allowed:['menu','catalog','market','details','select'],maxActions:6,maxRequests:2,timeoutMs:20000,width:1280,height:900};

it('拒绝未授权、任意目标及非法预算，不启动浏览器',async()=>{
  const stop=await observeDynamicFixture(permit,()=>{throw Error('不应访问');},()=>false);
  expect(stop).toMatchObject({stop:'denied',version:null,requests:0,observations:[]});
  for(const extra of [{target:'https://example.invalid'},{maxActions:20},{allowed:['send']}]){
    await expect(observeDynamicFixture({...permit,...extra} as DynamicFixturePermit,()=>null,()=>true)).rejects.toThrow('scope-rejected');
  }
});
const chrome=it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
chrome('独立 Chrome 离线运行动态菜单、详情和选中，不派发发送操作',async()=>{
  const allowed:string[]=[];
  const r=await observeDynamicFixture(permit,obs=>{
    if(obs.selected)return 'send';
    if(obs.dialog)return 'select';
    if(obs.route==='/market')return 'details';
    return obs.controls.some(c=>c.id==='market')?'market':obs.controls.some(c=>c.id==='catalog')?'catalog':'menu';
  },op=>{allowed.push(op);return true;});
  expect(r.steps).toEqual(['menu','catalog','market','details','select']);
  expect(allowed).toEqual(['enter',...r.steps]);
  expect(r).toMatchObject({stop:'denied',requests:2,formal:false});
  expect(r.observations.map(o=>[o.route,o.dialog,o.selected])).toEqual([
    ['/',false,false],['/',false,false],['/',false,false],['/market',false,false],['/market',true,false],['/market',false,true]]);
  expect(r.observations[3]?.controls).toContainEqual({id:'search',role:'searchbox',maxLength:50,expanded:null,pressed:null});
  expect(r.observations[0]?.viewport).toMatchObject({width:1280,height:900,dpr:1,visualScale:1});
  expect(r.graph?.checkpoint.states).toHaveLength(6);expect(r.graph?.checkpoint.edges).toHaveLength(5);
  expect(r.version).toBeTruthy();expect(r.ua).toContain('Chrome');
  expect(JSON.stringify(r)).not.toContain('PRIVATE-FIXTURE-VALUE');
},30000);
chrome('不可见目标、撤销授权、动作上限和循环分别停止',async()=>{
  const run=(choose:string,allowed=true,n=6)=>observeDynamicFixture({...permit,maxActions:n},()=>choose,stage=>stage==='enter'||allowed);
  const mobile=await observeDynamicFixture({...permit,width:390,height:844},()=>null,()=>true);
  expect(mobile.observations[0]?.viewport).toMatchObject({width:390,height:844,dpr:1,visualScale:1});
  expect(await run('select')).toMatchObject({stop:'denied',steps:[]});
  expect(await run('menu',false)).toMatchObject({stop:'denied',steps:[]});
  expect(await run('menu',true,1)).toMatchObject({stop:'budget',steps:['menu']});
  expect(await run('menu')).toMatchObject({stop:'loop',steps:['menu','menu']});
},60000);
