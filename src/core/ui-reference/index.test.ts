import {describe,it,expect} from 'vitest';
import {compareUiReference,digestUiReference,type UiReference,type UiActual} from './index.js';
const context={width:375,height:900,dpr:2,language:'zh-CN',state:'列表',browser:'chromium-v1',dataRevision:'d1',fontRevision:'f1',motion:'停止',scrollX:0,scrollY:0};
const rect={x:12,y:16,width:40,height:24};
const ref:UiReference={version:1,context,targets:[{id:'提交',rect,tolerance:{x:1,y:1,width:0,height:0}}]};
const actual:UiActual={context,targets:[{id:'提交',rect}]};
const anchor=digestUiReference(ref);
describe('审核后的布局基准',()=>{
  it('容差边界通过，超差记录轴和坐标',()=>{
    for(const [x,status] of [[13,'passed'],[14,'failed']] as const){
      const r=compareUiReference(ref,{...actual,targets:[{id:'提交',rect:{...rect,x}}]},anchor);
      expect(r.status).toBe(status);
      if(status==='failed') expect(r.differences).toEqual([{id:'提交',axis:'x',actual:14,expected:12,tolerance:1}]);
    }
  });
  it('渲染条件逐项绑定',()=>{
    for(const [k,v] of Object.entries(context)) expect(compareUiReference(ref,{...actual,context:{...context,[k]:typeof v==='number'?v+1:v+'2'}},anchor).status).toBe('indeterminate');
  });
  it('缺失、不唯一、无效观测均不通过',()=>{
    for(const targets of [[],[...actual.targets,...actual.targets],[{id:'提交',rect:null}],[{id:'提交',rect:{...rect,x:NaN}}]]) expect(compareUiReference(ref,{context,targets},anchor).status).toBe('indeterminate');
  });
  it('不可自行放宽已批准容差或使用空基准',()=>{
    const changed=structuredClone(ref); changed.targets[0]!.tolerance.x=10;
    expect(compareUiReference(changed,actual,anchor).status).toBe('indeterminate');
    expect(compareUiReference({...ref,targets:[]},actual,anchor).status).toBe('indeterminate');
  });
});
