import {describe,it,expect} from 'vitest';
import {designOfflineControlCards} from './control-design-cards.js';
const digest='sha256:'+'1'.repeat(64);
describe('离线控制审查设计卡',()=>{
  it('仅对声明存在的控制给出复核卡；无源事实不能升级为测试通过',()=>{
    const src={version:1,sourceDigest:digest,inventoryDigest:digest,surfaces:[
      {surface:'sql',present:true},{surface:'browser-output',present:true},{surface:'redirect',present:true}
    ],facts:[]};
    const report=designOfflineControlCards(JSON.stringify(src));
    expect(report.cards.map(c=>c.control)).toEqual(['parameter-binding','context-encoding']);
    expect(report.otherInScope).toEqual(['redirect-policy']);
    expect(report.unresolved).toContain('orm-binding');
    expect(report.cards.every(c=>c.reviewStatus==='pending-human-review' && c.artifactDigest===null)).toBe(true);
    expect(report).toMatchObject({executionStatus:'not-run',authorizesExecution:false});
  });
  it('复用清单边界，不接受目标、接口和脚本',()=>{
    expect(()=>designOfflineControlCards(JSON.stringify({target:'x',script:'x'}))).toThrow();
  });
});
