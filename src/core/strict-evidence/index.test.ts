import { expect,it } from 'vitest';
import { createStrictEvidence,strictEvidenceDigest } from './index.js';

const slots=[{id:'desktop',width:1440,height:900},{id:'mobile',width:390,height:844}];
it('未经源头复核的执行器和未知策略默认拒绝',()=>{
  for(const engine of ['playwright-test','reviewed-api-test','chrome-mcp','ui-reference','form-core','declarative-api'] as const)
    expect(()=>strictEvidenceDigest(engine)).toThrow('strict-evidence-rejected');
  expect(()=>createStrictEvidence('table-core',strictEvidenceDigest('scenario-core'),slots)).toThrow();
});
it('核验边界、字节指纹、不可冒用视口且失败需有屏幕证据',()=>{
  const window=createStrictEvidence('table-core',strictEvidenceDigest('table-core'),slots);
  const raw=Buffer.from('ok');
  const accept=window.admit(slots[0]!,'observation',raw,'passed',b=>b.length===2);
  expect(accept(raw)).toBe(true);
  expect(accept(Buffer.from('xx'))).toBe(false);
  expect(()=>window.admit(slots[0]!,'observation',raw,'passed',()=>true)).toThrow();
  expect(()=>window.admit({...slots[1]!,width:391},'observation',raw,'passed',()=>true)).toThrow();
  expect(()=>window.admit(slots[1]!,'failed-viewport-png',raw,'passed',()=>true)).toThrow();
  expect(()=>window.admit(slots[1]!,'observation',Buffer.alloc(4097),'failed',()=>true)).toThrow();
  expect(()=>window.admit(slots[1]!,'observation',raw,'failed',()=>false)).toThrow();
  const outcomes=new Map([['desktop','passed'],['mobile','failed']] as const);
  window.admit(slots[1]!,'observation',raw,'failed',()=>true);
  expect(window.complete(outcomes)).toBe(false);
  window.admit(slots[1]!,'failed-viewport-png',raw,'failed',()=>true);
  expect(window.complete(outcomes)).toBe(true);
});
