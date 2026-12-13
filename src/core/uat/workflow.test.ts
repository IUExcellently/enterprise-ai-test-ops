import {generateKeyPairSync, sign} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {readUatReport} from './workflow.js';

const time=(n:number)=>new Date(Date.UTC(2026,0,1,0,n)).toISOString();
const event=(state:string,n:number)=>({state,at:time(n),reviewer:'business-owner',basis:'合成业务记录'});
function sample(){
  return {kind:'testops.uat.v1',project:'workorders',version:'1.2.3',environment:'synthetic',owner:'business-owner',
    deadline:time(30),scope:'工单查询',exclusions:['不测试真实企业环境'],
    items:[{caseId:'tc-search',criterionId:'ac-list',requirementId:'req-query',module:'workorders',role:'manager',
      precondition:'合成账号',sitRunIds:['run-01m9q4y8fc1qwzjgv348cxxn5b'],history:[event('active',1),event('passed',2)]}],
    issues:[] as {id:string;caseId:string;category:string;status:string;basis:string}[],
    exceptions:[] as {issueId:string;owner:string;condition:string}[],
    signoff:{decision:'accepted',reviewer:'business-owner',at:time(20),reviewId:'review-1',basis:'工程替身，不是真实用户'}};
}
const pack=(v:unknown)=>Buffer.from(JSON.stringify(v));
const keys=generateKeyPairSync('ed25519');
function witness(bytes:Uint8Array){return {reviewer:'business-owner',publicKeyPem:keys.publicKey.export({type:'spki',format:'pem'}).toString(),signature:sign(null,bytes,keys.privateKey).toString('base64')};}
describe('UAT 人工验收，工程密钥仅作测试',()=>{
 it('SIT 和自称通过的 JSON 都不能签收',()=>{
   const b=pack(sample());expect(readUatReport(b)).toMatchObject({businessDecision:'not-signed',recordTrust:'unverified-draft',items:[{manualState:'passed'}],releaseDecision:'not-assessed'});
   const p=sample();p.items[0]!.history=[];expect(readUatReport(pack({...p,signoff:null}))).toMatchObject({outstanding:['tc-search'],items:[{projection:'Not Run'}]});
   expect(()=>readUatReport(pack(p))).toThrow();
 });
 it('离线独立签名绑定完整验收版本及手工记录，不签发发布结论',()=>{
   const b=pack(sample());expect(readUatReport(b,witness(b))).toMatchObject({businessDecision:'accepted',recordTrust:'reviewer-key-verified',releaseDecision:'not-assessed'});
   expect(()=>readUatReport(pack({...sample(),version:'1.2.4'}),witness(b))).toThrow();
   expect(()=>readUatReport(b,{...witness(b),reviewer:'ai'})).toThrow();
   expect(()=>readUatReport(b,{...witness(b),publicKeyPem:generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'}).toString()})).toThrow();
 });
 it('拒绝跳过验收、过期序列、未来事件及重复用例',()=>{
   for(const history of [[event('passed',1)],[event('active',1),event('active',2)],[event('active',2),event('failed',1)],[event('active',31)]]){
     const p=sample();p.items[0]!.history=history;expect(()=>readUatReport(pack({...p,signoff:null}),undefined,Date.parse(time(30)))).toThrow();
   }
   const p=sample();p.items.push({...p.items[0]!});expect(()=>readUatReport(pack(p))).toThrow();
 });
 it('未关闭问题不能无条件通过；有条件通过需逐项例外及责任人',()=>{
   const p=sample();p.items[0]!.history=[event('active',1),event('failed',2)];
   p.issues.push({id:'def-search',caseId:'tc-search',category:'functional',status:'open',basis:'工单排序观察'});
   expect(()=>readUatReport(pack(p))).toThrow();p.signoff.decision='conditional';expect(()=>readUatReport(pack(p))).toThrow();
   p.exceptions.push({issueId:'def-search',owner:'product-owner',condition:'补充排序复验'});const b=pack(p);
   expect(readUatReport(b,witness(b))).toMatchObject({businessDecision:'conditional',openIssues:['def-search'],outstanding:['tc-search']});
   p.exceptions[0]!.owner='';expect(()=>readUatReport(pack(p))).toThrow();
 });
 it('失败→复验→重新验收，保留历史；无新手工结果无法签收',()=>{
   const p=sample();p.items[0]!.history=[event('active',1),event('failed',2),event('retest',3)];
   expect(()=>readUatReport(pack(p))).toThrow();p.items[0]!.history.push(event('active',4),event('passed',5));
   const b=pack(p);expect(readUatReport(b,witness(b)).items[0]!.history.map(h=>h.state)).toEqual(['active','failed','retest','active','passed']);
 });
 it('拒绝同文档内嵌信任锚和未批准字段',()=>{
   expect(()=>readUatReport(pack({...sample(),trustedPublicKey:'self'}))).toThrow();
 });
});
