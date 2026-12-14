import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {designEfficientWeb} from './efficient-web-design.js';
import {verifyEfficientWebSources} from './efficient-web.js';

const material=(text:string)=>({text,digest:'sha256:'+createHash('sha256').update(text).digest('hex')});
const target={by:'testid',name:'preview'};
const prd={source:'PRD',...material('A1 | 回执 | 200\r\n\r\nA2 | 标签 | "a|b"')};
const ued={source:'UED',...material('U1 | 预览可见 | true')};
const input={version:1,caseId:'preview',documents:[prd,ued],
  sourceFiles:[{path:'src/view.tsx',...material('const label="实现错误";')}],
  actions:[{op:'navigate',path:'/preview'},{op:'click',target}],
  bindings:[{after:2,source:'PRD',ref:'A1',op:'expect-response',path:'/api/preview'},
    {after:1,source:'UED',ref:'U1',op:'expect-visible',target},
    {after:2,source:'PRD',ref:'A2',op:'expect-text',target}]};
it('按动作位置编译独立预期，保留原始行号和字节摘要，不复制源码',()=>{
  const result=designEfficientWeb(input);
  expect(result.coverage.map(a=>[a.ref,a.line,a.after,a.step])).toEqual([['U1',1,1,2],['A1',1,2,4],['A2',3,2,5]]);
  expect(result.plan.steps.map(s=>'expected' in s?s.expected:null)).toEqual([null,true,null,200,'a|b']);
  expect(result.script).not.toContain('实现错误');
  expect(result.executionAuthorized).toBe(false);
  expect(verifyEfficientWebSources(result.plan,[{source:'PRD',bytes:Buffer.from(prd.text)},
    {source:'UED',bytes:Buffer.from(ued.text)}]).planDigest).toBe(result.planDigest);
});
it('拒绝失配、重复、缺漏、越权断言及不透明正文',()=>{
  for(const change of [
    {documents:[prd,prd,ued]},{documents:[{...prd,text:prd.text+' '},ued]},
    {sourceFiles:[{...input.sourceFiles[0],text:'changed'}]},
    {bindings:input.bindings.slice(1)},{bindings:[...input.bindings,input.bindings[0]]},
    {bindings:[{...input.bindings[0],after:0},...input.bindings.slice(1)]},
    {bindings:[{...input.bindings[0],expected:201},...input.bindings.slice(1)]},
    {bindings:[{...input.bindings[0],ref:'A3'},...input.bindings.slice(1)]},
    {actions:[designEfficientWeb(input).plan.steps[1],input.actions[1]]},
    ...['跳过测试','U1 | 标签 | run()','U1 | 标签 | {}','U1 | 标签 | "true"'].map(text=>({documents:[prd,{source:'UED',...material(text)}]}))
  ])expect(()=>designEfficientWeb({...input,...change})).toThrow();
});


it('保留相同 Unicode 原文编号，并明确拒绝响应前插入断言',()=>{
  const ref='가'.normalize('NFD');
  const document={source:'UED',...material(ref+' | 预览可见 | true')};
  const plan=designEfficientWeb({...input,documents:[prd,document],
    bindings:input.bindings.map(b=>b.ref==='U1'?{...b,ref}:b)});
  expect(plan.coverage[0]).toMatchObject({ref,line:1,after:1});
  const [response,first,text]=input.bindings;
  expect(()=>designEfficientWeb({...input,bindings:[first,text,response]}))
    .toThrow('接口响应断言必须是触发点击之后的首项断言');
});
