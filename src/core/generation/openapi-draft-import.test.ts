import {describe,it,expect} from 'vitest';
import { importOpenApiDrafts } from './openapi-draft-import.js';
const when='2026-12-13T00:00:00Z';
const input={openapi:'3.1.0',info:{version:'1.2'},paths:{'/fixtures':{get:{operationId:'listFixtures',description:'这是未受信任的文档字段',parameters:[{$ref:'#/components/parameters/size'}],responses:{'200':{description:'ok'}}}}},components:{parameters:{size:{in:'query',name:'size',required:true,schema:{type:'integer',minimum:1,maximum:5}}}}};
describe('离线 OpenAPI 契约到原生待审资产',()=>{
  it('关联原始字节/指针、数值边界，绝不把导入视为授权',()=>{
    const result=importOpenApiDrafts(Buffer.from(JSON.stringify(input)),'json','fixture-a',when);
    const first=result.operations[0]!;
    expect(first).toMatchObject({locator:'#/paths/~1fixtures/get',parameters:[{name:'size',minimum:1,maximum:5}],testCase:{kind:'TestCase',review:{status:'draft'}},executionAuthorized:false});
    expect(first.designDrafts.map(x=>x.focus)).toEqual(['documented-response','missing-required','wrong-type','minimum','maximum']);
    expect(first.designDrafts.every(x=>x.businessExpectation==='requires-independent-review' && !x.executionAuthorized)).toBe(true);
    expect(first.designDrafts.at(-1)?.documentedBound).toBe(5);
    expect(JSON.stringify(result)).not.toContain('未受信任的文档字段');
    expect(importOpenApiDrafts(Buffer.from(JSON.stringify(input,null,1)),'json','fixture-a',when).sourceDigest).not.toBe(result.sourceDigest);
  });
  it('读取 OpenAPI 3.0 YAML 字节',()=>{
    const result=importOpenApiDrafts(Buffer.from("openapi: 3.0.3\ninfo: {version: v1}\npaths:\n  /status:\n    head:\n      responses: {'204': {description: ok}}\n"),'yaml','fixture-y',when);
    expect(result.operations[0]?.method).toBe('HEAD');
  });
  it.each(['https://example.invalid/doc','#/missing','#/components/parameters/size'])('拒绝远程、缺失和循环引用 %s',key=>{
    const bad={...input,components:{parameters:{size:{$ref:key}}}};
    expect(()=>importOpenApiDrafts(Buffer.from(JSON.stringify(bad)),'json','fixture-a',when)).toThrow();
  });
});
