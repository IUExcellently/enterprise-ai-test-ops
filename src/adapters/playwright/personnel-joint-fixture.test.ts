import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {preflightFormalUi} from '../../core/ui-reference/formal-preflight.js';
import {jointPersonnelModes} from '../../core/ui-reference/personnel-scenario.js';
import {ownedPersonnelScenarioBytes} from './personnel-joint-fixture.js';
import {buildJointPersonnelDesign} from './__fixtures__/joint-personnel-design.js';
import {reviewedFixtureBytes} from './reviewed-dispatch-assets.js';

it('五种夹具内容独立固化；旧三种正式字节、签名语义保持不变',()=>{
  const hashes=jointPersonnelModes.map(m=>createHash('sha256').update(ownedPersonnelScenarioBytes(m)).digest('hex'));
  expect(new Set(hashes).size).toBe(5);
  const old=reviewedFixtureBytes('normal','synthetic-personnel-search');
  expect(createHash('sha256').update(old).digest('hex')).toBe('898a05e1ad265a70ea0d11ab04d1278df1a000d4a7d943b4eb1bdabf8b8ef54b');
  expect(reviewedFixtureBytes('recovery','synthetic-personnel-search')).toEqual(old);
  expect(()=>ownedPersonnelScenarioBytes('not-a-mode' as never)).toThrow();
});
it('三个独立设计视口 × 五种目标固定十项断言；只通过预检，不统计原生 Run',()=>{
  const h='sha256:'+'1'.repeat(64),components={executorDigest:h,collectorDigest:h,evidencePolicyDigest:h},refs=new Set<string>();
  for(const vp of ['desktop','tablet','mobile'] as const){
    const design=buildJointPersonnelDesign(vp,'158.0.0.0');refs.add(design.referenceDigest);
    for(const m of jointPersonnelModes){
      const inputs=design.inputFor(m,components),p=preflightFormalUi(inputs);
      expect(p).toMatchObject({mode:m,viewport:vp,nativeRunId:null,formalGate:'not-run',executionAuthorized:false,pins:{referenceDigest:design.referenceDigest}});
      expect(p.assertions).toHaveLength(10);
    }
  }
  expect(refs.size).toBe(3);
});
