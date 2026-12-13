import {expect,it} from 'vitest';
import {captureUiFidelityLab,captureUiFidelityReference} from './ui-fidelity-lab.js';
import {digestUiFidelityReference} from '../../core/ui-reference/fidelity.js';
const runId='run-01jf3k8z9q4w7m2n5p6r8t0v1x';
it('拒绝未知来源、运行标识与视口，不启动浏览器',async()=>{
  await expect(captureUiFidelityLab('external' as 'normal','desktop',runId)).rejects.toThrow();
  await expect(captureUiFidelityLab('normal','desktop','new')).rejects.toThrow();
  await expect(captureUiFidelityReference('https://example.invalid' as 'mobile')).rejects.toThrow();
});
it.skipIf(process.env['TESTOPS_SYNTHETIC_FIDELITY_PROBE']!=='1')('固定双页的参考独立、三类视口和故障恢复（工程采集默认无截图）',async()=>{
  for(const viewport of ['desktop','tablet','mobile'] as const){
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
it.skipIf(process.env['TESTOPS_STATIC_REFERENCE_PROBE']!=='1')('禁网 Chrome 渲染受限清单：仅观察、无截图、无批准',async()=>{
  const {captureStaticUiContentReference}=await import('./ui-fidelity-lab.js');
  const raw=Buffer.from(JSON.stringify({format:'static-ui-content/v1',components:[{id:'title',role:'heading',text:'合成标题'},{id:'save',role:'button',text:'<img src=x>'}]}));
  const r=await captureStaticUiContentReference(raw,'tablet');expect(r.original).toEqual(raw);expect(r.networkRequests).toBe(0);expect(r.reference.context.render).toMatchObject({width:768,height:1024});expect(r.reference.targets.every(x=>x.mapping==='unmapped')).toBe(true);expect(r.reference.targets[1]?.rules.find(x=>x.metric==='width')?.expected).toBeGreaterThan(0);
},30000);
