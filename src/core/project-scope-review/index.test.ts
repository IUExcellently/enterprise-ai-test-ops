import { generateKeyPairSync, sign } from 'node:crypto';
import { describe,it,expect } from 'vitest';
import { canonicalJson } from '../assets/digest.js';
import { prepareProjectScope,projectScopeReviewMessage,verifyProjectScopeReview,bindProjectScopeHandoff } from './index.js';
const sha=(c:string)=>'sha256:'+c.repeat(64);
const selection={includedCases:['A'],excludedCases:['B'],roles:['viewer'],targets:['fixture'],operations:['observe'],forbiddenOperations:['select'],stopConditions:['on-selection'],evidence:['structured-observation'],maxOperations:4,maxDurationMs:100,pageIds:['index']};
const draft=prepareProjectScope(sha('a'),['B','A'],selection);
const key=generateKeyPairSync('ed25519'),trust={key:key.publicKey,reviewerId:'reviewer'};
const msg=projectScopeReviewMessage(draft,'reviewer',100,200,'f'.repeat(32));
const signed={...msg,signature:sign(null,Buffer.from(canonicalJson(msg)),key.privateKey).toString('base64url')};
const receipt=Buffer.from(JSON.stringify(signed));
const plan={packetDigest:draft.packetDigest,scopeDigest:draft.scopeDigest,planDigest:sha('b'),scriptDigest:sha('c'),caseIds:['A'],roles:['viewer'],targets:['fixture'],operations:['observe'],evidence:[],stopConditions:['on-selection'],maxOperations:2,maxDurationMs:50,pageIds:['index']};
describe('人工范围审签和独立脚本交接',()=>{
  it('签署范围不等于执行或采集授权',()=>{
    expect(verifyProjectScopeReview(draft,receipt,trust,150)).toMatchObject({scopeReview:'verified',executionAuthorization:'not-granted',evidenceAuthorization:'not-granted'});
    const fn=(scriptDigest:string)=>bindProjectScopeHandoff(draft,receipt,trust,{...plan,scriptDigest},150);
    expect(fn(sha('c'))).toMatchObject({admission:'review-required',executed:false});
    expect(fn(sha('d')).handoffDigest).not.toBe(fn(sha('c')).handoffDigest);
  });
  it('未签、未知签署者、无效时间、重复字段和材料漂移均拒绝',()=>{
    for(const raw of [Buffer.from(JSON.stringify(msg)),Buffer.from(JSON.stringify(signed).replace('{','{"nonce":"x",'))])
      expect(()=>verifyProjectScopeReview(draft,raw,trust,150)).toThrow();
    for(const at of [99,200])expect(()=>verifyProjectScopeReview(draft,receipt,trust,at)).toThrow();
    expect(()=>verifyProjectScopeReview(draft,receipt,{...trust,key:generateKeyPairSync('ed25519').publicKey},150)).toThrow();
    expect(()=>verifyProjectScopeReview({...draft,packetDigest:sha('1')},receipt,trust,150)).toThrow();
  });
  it('拒绝遗漏、范围交叉、主动写入、外部地址和未知字段',()=>{
    for(const delta of [{excludedCases:[]},{includedCases:['A','B']},{operations:['submit']},{operations:['select']},{targets:['https://example.invalid']},{password:'unused'},{maxOperations:0}])
      expect(()=>prepareProjectScope(sha('a'),['A','B'],{...selection,...delta})).toThrow();
  });
  it('交接不能扩大范围、清除停止条件或省略已选页面',()=>{
    for(const delta of [{caseIds:['B']},{roles:['operator']},{targets:['other']},{operations:['select']},{evidence:['failure-screenshot']},{stopConditions:[]},{pageIds:[]},{maxOperations:5},{maxDurationMs:101},{packetDigest:sha('0')}])
      expect(()=>bindProjectScopeHandoff(draft,receipt,trust,{...plan,...delta},150)).toThrow();
  });
});
