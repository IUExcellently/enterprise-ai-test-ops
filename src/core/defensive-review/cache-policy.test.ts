import {describe,expect,it} from 'vitest';
import {evaluateDefensiveCachePolicy as review} from './cache-policy.js';
describe('合成缓存配置的纯函数策略核对',()=>{
  it('敏感响应不能以重新验证或立即过期代替禁止存储',()=>{
    for(const h of ['no-cache','private, max-age=0','public']) expect(review('sensitive',h).reason).toBe('no-store-required');
    expect(review('sensitive',' PRIVATE , No-Store ').verdict).toBe('conforms');
  });
  it('区分个人及公开响应，并拒绝冲突组合',()=>{
    expect(review('personal','public, max-age=60').verdict).toBe('violates');
    expect(review('public','public, max-age=60').verdict).toBe('conforms');
    expect(review('personal','private, max-age=60').verdict).toBe('conforms');
    for(const h of ['public, private','no-store, max-age=60']) expect(review('public',h).reason).toBe('conflicting-policy');
  });
  it('不回显输入，不将重复、未知、超长或不可判定配置视为通过',()=>{
    for(const h of ['max-age=1,max-age=2','','fixture-unknown','private\n','x'.repeat(257),null]){
      const r=review('personal',h);
      expect(r).toMatchObject({verdict:'indeterminate',formalExecution:'not-run',formalEvidence:false});
      expect(JSON.stringify(r)).not.toContain('fixture-unknown');
    }
    expect(review({},'private').verdict).toBe('indeterminate');
  });
});
