import {expect,it} from 'vitest';
import {captureUiFidelityLab,captureUiFidelityReference} from './ui-fidelity-lab.js';
import {digestUiFidelityReference} from '../../core/ui-reference/fidelity.js';
const runId='run-01jf3k8z9q4w7m2n5p6r8t0v1x';
it('拒绝未知来源、运行标识与视口，不启动浏览器',async()=>{
  await expect(captureUiFidelityLab('external' as 'normal','desktop',runId)).rejects.toThrow();
  await expect(captureUiFidelityLab('normal','desktop','new')).rejects.toThrow();
  await expect(captureUiFidelityReference('https://example.invalid' as 'mobile')).rejects.toThrow();
});
it.skipIf(process.env['TESTOPS_SYNTHETIC_FIDELITY_PROBE']!=='1')('固定双页的参考独立、两类视口和故障恢复（工程采集默认无截图）',async()=>{
  for(const viewport of ['desktop','mobile'] as const){
    const {reference,original}=await captureUiFidelityReference(viewport);
    const pin=digestUiFidelityReference(reference,original);
    for(const mode of ['normal','fault','recovery'] as const){
      const sample=await captureUiFidelityLab(mode,viewport,runId,undefined,{expectedReferenceDigest:pin});
      expect(sample.pixelSummary).toBeUndefined();expect(sample.networkRequests).toBe(0);
      const seen=new Map(sample.observation.values.map(v=>[v.actualId+'/'+v.metric,v.actual]));
      const different=reference.targets.flatMap(t=>t.rules.filter(v=>v.expected!==seen.get(t.actualId+'/'+v.metric)).map(v=>t.actualId+'/'+v.metric));
      if(mode==='fault'){
        expect(different).toContain('action/background');
        if(viewport==='mobile'){expect(different).toContain('stage/overflow');expect(different).toContain('caption/truncation');}
      }else expect(different).toEqual([]);
    }
  }
},120000);
