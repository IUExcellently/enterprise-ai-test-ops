import {expect,it} from 'vitest';
import {analyzeRuntimeStructure} from './index.js';
import {probeFixedRuntimeStructure} from './fixed-cdp.js';

const c={node:1,tag:'input',role:'textbox',visible:true,enabled:true,listeners:['focusout','mouseenter','pointerenter']};
const sample={version:1,controls:[c],resources:['Script','Stylesheet','Fetch','Fetch'],sourceMapCount:1};
it('能力提示区分直接监听、语义推断与不可操作，不把交互当作预期',()=>{
  const result=analyzeRuntimeStructure({...sample,controls:[c,{...c,node:2,enabled:false},{...c,node:3,tag:'div',role:'unknown',listeners:[]}]});
  expect(result).toMatchObject({formalReady:false,expectations:[],resourceCounts:{Fetch:2},controls:[
    {direct:['blur','hover'],events:['blur','change','hover','input'],state:'candidate'},{state:'unavailable'},{state:'unknown'}]});
});
it('拒绝重复节点、越界、未知事件及额外信息，不转录输入',()=>{
  for(const row of [{url:'private'},{controls:[c,c]},{controls:[{...c,value:'private'}]},{resources:['private']},
    {sourceMapCount:-1},{controls:[{...c,listeners:['private']}]},{controls:Array.from({length:257},(_,i)=>({...c,node:i+1}))}]){
    expect(()=>analyzeRuntimeStructure({...sample,...row})).toThrow('runtime-projection-invalid');
  }
});

// 合成工程专用：固定无网络页面，批量关联 CDP 后端节点，不接受外部地址或宿主页。
it.runIf(process.env.TESTOPS_RUNTIME_HINTS_FIXTURE==='1')('固定离线 Chrome 以一次监听器遍历关联多控件',async()=>{
  const result=await probeFixedRuntimeStructure();
  expect(result.controls.map(x=>x.direct)).toEqual([['click','hover'],['blur','change','input'],[]]);
  expect(result.controls.map(x=>x.state)).toEqual(['candidate','candidate','candidate']);
  expect(result.controls.map(x=>x.hints)).toMatchObject([
    {cssHover:true,delegated:['click'],appeared:false},
    {cssHover:false,delegated:['click'],appeared:false},
    {cssHover:true,delegated:['click'],appeared:true},
  ]);
},15000);

it('委托或 CSS 候选本身不证明可操作或可以执行',()=>{
  const v={node:1,tag:'div',role:'generic',visible:true,enabled:true,listeners:[],delegated:['click'],cssHover:true,appeared:false};
  const projection={...sample,version:2,controls:[v]};
  expect(analyzeRuntimeStructure(projection)).toMatchObject({formalReady:false,controls:[
    {state:'unknown',events:[],hints:{candidates:['click','hover']}}]});
  for(const extra of [{delegated:['mouseenter']},{cssHover:'yes'},{appeared:0},{raw:'no'}]){
    expect(()=>analyzeRuntimeStructure({...projection,controls:[{...v,...extra}]})).toThrow('runtime-projection-invalid');
  }
});
