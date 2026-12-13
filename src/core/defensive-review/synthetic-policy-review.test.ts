import {describe,it,expect} from 'vitest';
import {reviewSyntheticPolicySamples as review} from './synthetic-policy-review.js';
const doc = {version:1,fixture:'synthetic-directory-v1',sourceDigest:'sha256:'+'1'.repeat(64)};
const samples=[
  {scenario:'own-record',status:200,body:{id:'fixture-person-a',tenant:'fixture-tenant-a'}},
  ...['anonymous','expired'].map(scenario=>({scenario,status:401,body:{code:'NO_SESSION'}})),
  ...['role-denied','other-tenant'].map(scenario=>({scenario,status:403,body:{code:'FORBIDDEN'}})),
  {scenario:'internal-error',status:500,body:{code:'INTERNAL_ERROR'}},
];
const run=(rows:unknown[])=>review(JSON.stringify({...doc,samples:rows}));
describe('合成目录权限与错误响应样本',()=>{
  it('六份完整样本只说明样本匹配，不授予运行或签发正式证据',()=>{
    expect(run(samples)).toMatchObject({conclusion:'matches-samples',formalExecution:'not-run',formalEvidence:false,grantsExecution:false});
  });
  it('缺失为不完整，错误响应即使同状态也不得通过',()=>{
    expect(run([]).conclusion).toBe('incomplete');
    expect(run([{scenario:'other-tenant',status:403,body:{code:'FORBIDDEN',privateId:'x'}}]).checks[4]?.verdict).toBe('mismatch');
    expect(run([{scenario:'anonymous',status:200,body:{code:'NO_SESSION'}}]).checks[1]?.findings).toContain('status-mismatch');
  });
  it('不回显敏感值、未知键、调试标记，修正后独立核对',()=>{
    const report=run([...samples.slice(0,-1),{scenario:'internal-error',status:500,
      body:{code:'INTERNAL_ERROR',privateField:['SYNTHETIC_PRIVATE_MARKER','SYNTHETIC_DEBUG_MARKER']}}]);
    expect(report.checks.at(-1)?.findings).toEqual(['public-body-mismatch','private-marker-exposed','debug-marker-exposed']);
    expect(JSON.stringify(report)).not.toMatch(/SYNTHETIC_|privateField/);
    expect(run(samples).conclusion).toBe('matches-samples');
  });
  it('拒绝重复、无界输入、额外目标及无效格式，错误不引用原始内容',()=>{
    expect(()=>run([samples[0],samples[0]])).toThrow();
    expect(()=>review('x'.repeat(32769))).toThrow();
    expect(()=>review(JSON.stringify({...doc,samples,target:'x'}))).toThrow();
    expect(()=>review('secret text')).toThrow('无效的离线合成响应样本');
  });
});
