import {describe,it,expect} from 'vitest';
import {prepareDefensiveReview} from './index.js';
const digest='sha256:'+'1'.repeat(64);
const input={version:1,sourceDigest:digest,inventoryDigest:digest,surfaces:[{surface:'sql',present:true},{surface:'redirect',present:false}],
  facts:[{control:'parameter-binding',artifactDigest:digest}]};
const plan=(v:unknown)=>prepareDefensiveReview(JSON.stringify(v));
describe('离线防御审查计划',()=>{
  it('记录独立补充来源及控制声明，不覆盖来源且不签发通过或执行授权',()=>{
    const source=JSON.stringify(input), p=prepareDefensiveReview(source);
    expect(p.origin).toBe('supplemental-defensive-review');
    expect(p.sourceDigest).toBe(digest);
    expect(p.executionStatus).toBe('not-run');
    expect(p.checks.find(c=>c.surface==='sql')).toMatchObject({applicability:'in-scope',artifactDigest:digest,reviewStatus:'pending-human-review'});
    expect(p.checks.find(c=>c.surface==='redirect')).toMatchObject({applicability:'reported-absent',reviewStatus:'pending-human-review'});
    expect(p.checks.find(c=>c.surface==='identity')).toMatchObject({applicability:'unknown',artifactDigest:null});
    expect(JSON.stringify(input)).toBe(source);
  });
  it('没有声明的控制既不是安全通过，也不是确定的漏洞',()=>{
    const p=plan({...input,surfaces:[],facts:[]});
    expect(p.checks).toHaveLength(14);
    expect(p.checks.every(c=>c.applicability==='unknown' && c.reviewStatus==='pending-human-review')).toBe(true);
  });
  it('拒绝任意文本、脚本、目标和无法核对的摘要',()=>{
    for(const v of [{...input,target:'localhost'},{...input,version:2},{...input,sourceDigest:'1'},
      {...input,surfaces:[{surface:'input',present:'yes'}]},
      {...input,facts:[{...input.facts[0],script:'not-an-input'}]},
      {...input,facts:[{control:'arbitrary',artifactDigest:digest}]}]) expect(()=>plan(v)).toThrow();
  });
  it('拒绝重复以及与功能面不一致的控制声明',()=>{
    for(const v of [{...input,surfaces:[...input.surfaces,...input.surfaces]},
      {...input,facts:[...input.facts,...input.facts]},{...input,surfaces:[]},
      {...input,surfaces:[{surface:'sql',present:false}]}]) expect(()=>plan(v)).toThrow();
  });
  it('文本字节和集合个数都有限制',()=>{
    expect(()=>prepareDefensiveReview(' '.repeat(16385))).toThrow();
    expect(()=>plan({...input,surfaces:Array.from({length:15},()=>({surface:'sql',present:true}))})).toThrow();
  });
});
