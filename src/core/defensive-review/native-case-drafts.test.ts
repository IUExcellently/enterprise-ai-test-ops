import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createSchemaValidator } from '../assets/schema.js';
import { buildDefensiveCaseDrafts } from './native-case-drafts.js';

const stamp='2026-12-13T00:00:00.000Z', d='sha256:'+'a'.repeat(64);
const base={version:1, sourceDigest:d, inventoryDigest:d, surfaces:[{surface:'sql',present:true},
  {surface:'redirect',present:true},{surface:'orm',present:false}],facts:[{control:'parameter-binding',artifactDigest:d}]};
const pack=(v:unknown)=>Buffer.from(JSON.stringify(v));
describe('防御设计转原生待审手工用例',()=>{
  it('两种适用控制进入原生 Schema，区分无事实、未知、不适用及未运行',()=>{
    const bytes=pack(base), r=buildDefensiveCaseDrafts(bytes,stamp);
    expect(r.inputDigest).toBe('sha256:'+createHash('sha256').update(bytes).digest('hex'));
    expect(r.reportedAbsent).toEqual(['orm-binding']);expect(r.unknown).toHaveLength(11);
    expect(r.cases).toHaveLength(2);
    const validator=createSchemaValidator();
    for(const c of r.cases){
      expect(validator(c,c.id).ok).toBe(true);
      expect(c).toMatchObject({testType:'manual',review:{status:'draft'},automation:{status:'none'},covers:[]});
    }
    expect(r.cases[0]?.links).toContainEqual({system:'declared-artifact',key:d});
    expect(r.cases[1]?.links.some(x=>x.system==='declared-artifact')).toBe(false);
    expect(r).toMatchObject({executionStatus:'Not Run',executionAuthorized:false,formalEvidenceCount:0,formalGate:null});
  });
  it('原文字节改变产生新的来源绑定；同一字节和时间再导入可复现',()=>{
    const a=buildDefensiveCaseDrafts(pack(base),stamp);
    expect(buildDefensiveCaseDrafts(pack(base),stamp)).toEqual(a);
    const b=buildDefensiveCaseDrafts(Buffer.from(JSON.stringify(base,null,2)),stamp);
    expect(a.cases[0]?.id).not.toBe(b.cases[0]?.id);
  });
  it('拒绝增权、额外目标、过载、二义键及非法时间；不复述输入',()=>{
    for(const bad of [pack({...base,executionAuthorized:true}),pack({...base,target:'PRIVATE_SENTINEL'}),Buffer.alloc(16385),
      Buffer.from(JSON.stringify(base).replace('"version":1','"version":2,"version":1'))]){
      expect(()=>buildDefensiveCaseDrafts(bad,stamp)).toThrow();
    }
    expect(()=>buildDefensiveCaseDrafts(pack(base),'2026-02-30T00:00:00Z')).toThrow();
  });
});
