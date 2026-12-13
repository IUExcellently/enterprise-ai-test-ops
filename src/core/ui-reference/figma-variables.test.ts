import {createHash} from 'node:crypto';
import {describe,it,expect} from 'vitest';
import {resolveOfflineFigmaVariable} from './figma-variables.js';

const fixture=(alias='b',t='FLOAT',light:unknown=0)=>({meta:{variables:{
  a:{id:'a',resolvedType:'FLOAT',variableCollectionId:'first',valuesByMode:{day:{type:'VARIABLE_ALIAS',id:alias}}},
  b:{id:'b',resolvedType:t,variableCollectionId:'second',valuesByMode:{light,dark:12}}
},variableCollections:{first:{id:'first',modes:[{modeId:'day'}]},second:{id:'second',modes:[{modeId:'light'},{modeId:'dark'}]}}}});
function run(data:unknown=fixture(),modes:Record<string,string>={first:'day',second:'light'},key='a',digest?:string){
  const bytes=Buffer.from(JSON.stringify(data));return resolveOfflineFigmaVariable(bytes,digest??'sha256:'+createHash('sha256').update(bytes).digest('hex'),key,modes);
}
describe('固定摘要的离线 Figma 变量',()=>{
  it('按每个集合显式选择模式并保留零值',()=>{
    expect(run()).toMatchObject({status:'resolved',value:0,chain:['a','b']});expect(run(fixture(),{first:'day',second:'dark'})).toMatchObject({value:12});
  });
  it('不以默认值替代缺少的模式',()=>{expect(run(fixture(),{first:'day'})).toEqual({status:'unresolved',reason:'unresolved-mode'});});
  it('阻断循环、未知变量和别名类型不匹配',()=>{
    expect(run(fixture('a'))).toMatchObject({reason:'alias-cycle'});expect(run(fixture('c'))).toMatchObject({reason:'missing-variable'});expect(run(fixture('b','BOOLEAN',false))).toMatchObject({reason:'alias-type-mismatch'});
  });
  it('解析颜色，拒绝坏通道、未授权文本与变更的原文',()=>{
    expect(run(fixture('b','COLOR',{r:0,g:0.5,b:1,a:1}),{second:'light'},'b')).toMatchObject({value:[0,0.5,1,1]});
    expect(run(fixture('b','COLOR',{r:2,g:1,b:1,a:1}),{second:'light'},'b')).toMatchObject({status:'unresolved'});
    expect(run(fixture('b','STRING','private'),{second:'light'},'b')).toEqual({status:'unresolved',reason:'text-not-disclosed'});
    expect(run(fixture(),{},'a','0'.repeat(64))).toMatchObject({reason:'digest-mismatch'});
  });
});

import {inspectOfflineFigmaBindings} from './figma-offline-adapter.js';
it('绑定已固定节点和变量导出；复合绑定保持不可判定，不产生批准',()=>{
  const raw=Buffer.from(JSON.stringify({version:'r1',nodes:{'1:2':{document:{id:'1:2',type:'FRAME',boundVariables:{opacity:{type:'VARIABLE_ALIAS',id:'a'},fills:[{type:'VARIABLE_ALIAS',id:'b'}]}}}}}));
  const vars=Buffer.from(JSON.stringify(fixture())),hash=(b:Buffer)=>'sha256:'+createHash('sha256').update(b).digest('hex');
  const result=inspectOfflineFigmaBindings(raw,{fileKey:'test',nodeId:'1:2',revision:'r1',sourceDigest:hash(raw)},vars,hash(vars),{first:'day',second:'light'});
  expect(result).toMatchObject({rows:[{nodeId:'1:2',field:'fills',result:{status:'unresolved'}},{field:'opacity',result:{status:'resolved',value:0}}],formalGate:false,approved:false});
});
