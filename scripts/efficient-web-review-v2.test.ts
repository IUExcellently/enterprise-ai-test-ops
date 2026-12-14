import {createHash} from "node:crypto";
import {readFileSync} from 'node:fs';
import {expect,it} from 'vitest';
import {prepareEfficientWebReviewV2 as prepare} from '../src/core/generation/efficient-web-review-v2.js';
import {compileEfficientWeb,type EfficientWebPlan} from '../src/core/generation/efficient-web.js';

const read=(name:string)=>readFileSync(new URL('../examples/independent-efficiency-pilot/'+name,import.meta.url));
const plan=JSON.parse(read('astra-plan.json').toString()) as EfficientWebPlan;
const docs=[{source:'PRD',bytes:read('requirements.md')},{source:'UED',bytes:read('ued.md')}] as const;
const bytes=(data:unknown)=>Buffer.from(JSON.stringify(data));
const scope=JSON.parse(read('astra-scope-v2.json').toString()) as {steps:{step:number}[]};
it('完整保留预约项目 26 步，绑定编译产物及独立材料，不能用于放行',()=>{
  const packet=prepare(plan,bytes(scope),docs);
  const compiled=compileEfficientWeb(plan);
  expect(packet).toMatchObject({steps:scope.steps,formalReady:false,executionAuthorized:false,evidenceAuthorized:false,
    engineeringOnly:true,scriptDigest:compiled.scriptDigest,planDigest:compiled.planDigest,assertions:compiled.assertions});
  expect(packet.steps).toHaveLength(26);
  expect(JSON.stringify(packet)).not.toContain('合成申请人');
  expect(prepare(plan,bytes({...scope,viewport:'375x900'}),docs).reviewDigest).not.toBe(packet.reviewDigest);
});
it('拒绝暗改范围、重排、省略、被动响应串步和未知字段',()=>{
  for(const change of [{target:'https://example.org/'},{target:'http://127.0.0.1:8192/a'},
    {browser:'firefox'},{profile:'write'},{method:'POST'},{evidence:'all'},{viewport:'5000x333'},
    {steps:scope.steps.slice(0,24)},{steps:[...scope.steps].reverse()},
    ...[{step:1,path:'/other'},{step:8,valueDigest:'wrong'},{step:20,effect:'local-ui'},
      {step:21,afterStep:19},{step:20,path:'/api/other'}].map(patch=>({
      steps:scope.steps.map(s=>s.step===patch.step?{...s,...patch}:s)}))]){
    expect(()=>prepare(plan,bytes({...scope,...change}),docs)).toThrow();
  }
});
it('原件、引用和敏感操作分别独立拒绝',()=>{
  expect(()=>prepare(plan,bytes(scope),[docs[0],{source:'UED',bytes:Buffer.from('x')}])).toThrow();
  const missing=structuredClone(plan);
  Object.assign(missing.steps[1]!,{ref:'AC-404'});
  expect(()=>prepare(missing,bytes(scope),docs)).toThrow();
  const unsafe=structuredClone(plan);
  const declarations=structuredClone(scope);
  for(const row of [unsafe.steps[19],declarations.steps[19]])Object.assign(row!,{target:{by:'text',name:'提交'}});
  expect(()=>prepare(unsafe,bytes(declarations),docs)).toThrow();
});
it('几何原件按已有 UED 契约绑定，拒绝错误视口、字段、目标和来源',()=>{
  const original=readFileSync(new URL('../examples/independent-modal-pilot/geometry.json',import.meta.url));
  const target={by:'testid',name:'settings'};
  const review=(raw=original,viewport='1280x720',source:'PRD'|'UED'='UED')=>{
    const digest='sha256:'+createHash('sha256').update(raw).digest('hex');
    const input={version:1,caseId:'prefs',steps:[{op:'navigate',path:'/prefs'},
      {op:'expect-visible',target,expected:true,source,ref:'UI-01',digest}]};
    return prepare(input,bytes({...scope,viewport,steps:[
      {step:1,op:'navigate',path:'/prefs',effect:'local-navigation'},
      {step:2,op:'expect-visible',target,effect:'observe'},
    ]}),[{source,bytes:raw}]);
  };
  expect(review()).toMatchObject({assertions:[{step:2,metric:'width',geometryBindingDigest:expect.stringMatching(/^sha256:/u) as unknown}],
    formalReady:false,uiAuthorized:false});
  expect(()=>review(original,'375x900')).toThrow();
  expect(()=>review(original,'1280x720','PRD')).toThrow();
  const shape=JSON.parse(original.toString()) as Record<string,unknown>;
  for(const change of [{ref:'UI-02'},{target:{...target,name:'other'}},{viewport:{width:1280,height:720,dpr:2}},
    {arbitrary:true},{metric:'unknown'}])expect(()=>review(bytes({...shape,...change}))).toThrow();
  expect(()=>review(bytes({ref:'UI-01'}))).toThrow();
});
