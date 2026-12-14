import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {compileEfficientWeb,verifyEfficientWebSources} from './efficient-web.js';

const bytes=Buffer.from('PRD: AC-1');
const citation={source:'PRD',ref:'AC-1',digest:'sha256:'+createHash('sha256').update(bytes).digest('hex')};
const target={by:'label',name:'姓名'};
const assertion={op:'expect-value',target,expected:'张三',...citation};
const input={version:1,caseId:'visit',steps:[
  {op:'navigate',path:'/visits'},{op:'hover',target},{op:'click',target},
  {op:'fill',target,value:'张三'},{op:'blur',target},{op:'select',target:{by:'testid',name:'lang'},value:'zh'},
  {op:'click',target},{op:'expect-response',path:'/api/visits',expected:200,...citation},
  {op:'expect-visible',target,expected:true,...citation},assertion,
]};
it('预期与动作绑定且无执行权限；跨材料字节不继承',()=>{
  const compiled=compileEfficientWeb(input);
  expect(compiled.assertions).toHaveLength(3);
  expect(compiled.executionAuthorized).toBe(false);
  expect(compiled.script).toContain('runEfficientWeb(page,');
  expect(verifyEfficientWebSources(input,[{source:'PRD',bytes}]).planDigest).toBe(compiled.planDigest);
  expect(()=>verifyEfficientWebSources(input,[{source:'UED',bytes}])).toThrow();
  expect(()=>verifyEfficientWebSources(input,[{source:'PRD',bytes:Buffer.from('changed')}])).toThrow();
  expect(compileEfficientWeb({...input,steps:[{...assertion,expected:'李四'}]}).planDigest).not.toBe(compiled.planDigest);
});
it('拒绝超范围及歧义输入',()=>{
  for(const bad of [{...input,steps:[]},{...input,steps:Array.from({length:101},()=>assertion)},
    {...input,steps:[{op:'click',target}]},{...input,executionAuthorized:true},
    {...input,sourceFiles:[{path:'src/index.ts',digest:citation.digest}]},
    ...[{op:'navigate',path:'//example.invalid'},{op:'navigate',path:'/../api'},{op:'click',target:{by:'css',name:'body'}},
      {...assertion,source:'source'},{...assertion,action:'extra'},{...assertion,digest:'sha256:'+'0'.repeat(64)},
      {op:'expect-response',path:'/api',expected:200,...citation},
      {op:'expect-response',path:'/api',expected:400,...citation}].map(row=>({...input,steps:[row,assertion]}))]){
    expect(()=>compileEfficientWeb(bad)).toThrow('invalid-efficient-web-plan');
  }
});

it('限定 Escape 及勾选断言，不允许提交快捷键、额外字段或隐式预期',()=>{
  const checked={op:'expect-checked',target,expected:false,...citation};
  const press={op:'press',target,key:'Escape'};
  const plan={...input,steps:[{op:'check',target},{op:'uncheck',target},press,checked]};
  expect(compileEfficientWeb(plan).plan).toEqual(plan);
  for(const row of [{...press,key:'Enter'},{...press,key:'Alt+Escape'},{...press,repeat:1},
    {op:'check',target,force:true},{...checked,expected:'false'},{...checked,source:'code'},
    {op:'expect-checked',target,expected:true}]){
    expect(()=>compileEfficientWeb({...plan,steps:[row,checked]})).toThrow('invalid-efficient-web-plan');
  }
});

it('展开和可用性必须绑定独立布尔预期，不允许指定任意属性',()=>{
  for(const op of ['expect-enabled','expect-expanded']){
    const row={op,target,expected:false,...citation};
    const compile=(step:unknown)=>compileEfficientWeb({...input,steps:[step]});
    expect(compile(row).plan.steps).toEqual([row]);
    expect(compile(row).planDigest).not.toBe(compile({...row,expected:true}).planDigest);
    for(const bad of [{...row,expected:'false'},{...row,source:'code'},{...row,attribute:'value'},{op,target,expected:true}]){
      expect(()=>compile(bad)).toThrow('invalid-efficient-web-plan');
    }
  }
});
