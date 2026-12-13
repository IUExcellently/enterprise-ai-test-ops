import {expect,it} from 'vitest';
import {checkOpenApiResponseSample} from './openapi-draft-import.js';
const base={type:'object',additionalProperties:false,properties:{id:{type:'integer',minimum:1,maximum:5},name:{type:'string'}},required:['id']};
const check=(sample:string,schema:unknown=base,status='200')=>checkOpenApiResponseSample(Buffer.from(JSON.stringify({openapi:'3.1.0',info:{version:'1'},components:{schemas:{Row:schema}},paths:{'/fixture':{get:{responses:{'200':{content:{'application/json':{schema:{$ref:'#/components/schemas/Row'}}}}}}}}})), 'json',{method:'GET',path:'/fixture',status},Buffer.from(sample));
it.each([['{"id":1}','match'],['{"id":5,"name":"a"}','match'],['{"id":6}','mismatch'],['{}','mismatch'],['{"id":1,"private":true}','mismatch'],['{"id":"1"}','mismatch'],['{"id":1,"id":2}','indeterminate']])('离线样本 %s → %s',(data,status)=>expect(check(data)).toMatchObject({status,formalEvidence:false,executionAuthorized:false}));
it('未知响应、未声明的执行语义、远程引用与超预算均不可判定',()=>{
  expect(check('{}',base,'201').status).toBe('indeterminate');
  expect(check('{"id":1}',{...base,properties:{...base.properties,name:{type:'string',pattern:'x'}}}).status).toBe('indeterminate');
  expect(check('{}',{$ref:'https://synthetic.invalid/schema'}).status).toBe('indeterminate');
  expect(check(' '.repeat(65537)).status).toBe('indeterminate');
  expect(JSON.stringify(check('{"privateSecret":9}'))).not.toContain('privateSecret');
});
it('不允许解析器舍入将非整数样本伪装为通过',()=>expect(check('{"id":1.0000000000000001}').status).toBe('indeterminate'));
