import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {reviewApiPlan} from './api-plan.js';
import {compileEfficientWeb} from './efficient-web.js';
import {bindEfficientWebApi} from './efficient-web-api-bind.js';

const sha=(bytes:Uint8Array)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const bytes=Buffer.from('AC-1 列表返回 200\nAC-2 统计返回 204');
const documents=[{source:'PRD' as const,bytes}];
const steps=['list','summary'].flatMap((name,i)=>[
  {op:'click',target:{by:'testid',name}},
  {op:'expect-response',source:'PRD',ref:'AC-'+(i+1),digest:sha(bytes),path:'/api/'+name,expected:i===0?200:204}
]);
const web={version:1,caseId:'web-search',steps};
const entries=['list','summary'].map((name,i)=>({webStep:2*i+2,apiCaseId:'api-'+name,method:'GET',
  auth:'none',path:'/api/'+name,status:i===0?200:204,ref:'AC-'+(i+1),digest:sha(bytes)}));
const catalog={version:1,webPlanDigest:compileEfficientWeb(web).planDigest,
  webCaseId:web.caseId,target:'http://127.0.0.1:18080/',entries};
const raw=Buffer.from(JSON.stringify(catalog));
function bind(data:unknown){
  const b=Buffer.from(JSON.stringify(data));
  return bindEfficientWebApi(web,documents,b,sha(b));
}

it('独立目录按步绑定、原生计划按原始字节复核，未产生 API 成绩或授权',()=>{
  const result=bind(catalog);
  expect(result).toEqual(bind(catalog));
  expect(result).toMatchObject({apiOutcome:'not-run',formalReady:false,executionAuthorized:false,evidenceAuthorized:false});
  const actual=reviewApiPlan(Buffer.from(result.apiPlanJson));
  expect('sha256:'+actual.sha256).toEqual(result.apiPlanDigest);
  expect(actual.plan.steps).toEqual([{id:'api-list',path:'/api/list',expect:{status:200}},
    {id:'api-summary',path:'/api/summary',expect:{status:204}}]);
  expect(bind({...catalog,target:'http://127.0.0.1:18081/'}).bindingDigest).not.toBe(result.bindingDigest);
});
it('拒绝目录、原文、计划漂移和重复键',()=>{
  expect(()=>bindEfficientWebApi(web,documents,Buffer.concat([raw,Buffer.from(' ')]),sha(raw))).toThrow();
  expect(()=>bindEfficientWebApi(web,[{source:'PRD',bytes:Buffer.from('新')}],raw,sha(raw))).toThrow();
  const dup=Buffer.from(raw.toString().replace('"method":"GET"','"method":"POST","method":"GET"'));
  expect(()=>bindEfficientWebApi(web,documents,dup,sha(dup))).toThrow();
  for(const change of [{webPlanDigest:sha(raw)},{webCaseId:'other'},{target:'https://example.invalid/'},
    {entries:entries.slice(1)},{entries:[...entries].reverse()},{approved:true}]){
    expect(()=>bind({...catalog,...change})).toThrow();
  }
});
it('拒绝缺失认证声明、额外正文、写入、成绩注入、重复用例或预期替换',()=>{
  for(const patch of [{auth:undefined},{auth:'bearer'},{headers:{}},{body:{}},{method:'POST'},
    {observedStatus:200},{apiCaseId:'api-summary'},{apiCaseId:'api-key-secret'},{apiCaseId:web.caseId},{webStep:1},
    {path:'/other'},{status:201},{ref:'AC-2'},{digest:sha(raw)}]){
    expect(()=>bind({...catalog,entries:[{...entries[0],...patch},entries[1]]})).toThrow();
  }
});
