// @ts-check
import { expect, test } from '@playwright/test';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { probeClickReachability } from 'ai-testops/playwright/ui-occlusion';
import { verifySyntheticVisualFixture } from '../../../../../src/adapters/playwright/visual-baseline.js';
import { demoOrigin, environmentFor, key, openFixture, profiles, restrictDemo, revision } from '../context.mjs';

/** @param {string} s @returns {unknown} */
const parse = s => JSON.parse(s);

test('合成区域：保存按钮可点，SAVE 字样保持完整', { tag:'@tc-pixel-001' }, async ({page,browser},info)=>{
  const name=info.project.name;
  if (!profiles.some(p=>p.name===name)) throw new Error('未知视口');
  if (info.config.updateSnapshots!=='none') throw new Error('禁止本测试更新截图基线');
  const report=process.env.TESTOPS_REPORTER_OUTPUT,run=process.env.TESTOPS_RUN_ID;
  if (!report || !run || !/^run-[a-z0-9]{26}$/.test(run)) throw new Error('缺少可验证的测试运行快照');
  const runData=parse(readFileSync(join(dirname(report),'..',run+'.json'),'utf8'));
  if (!runData || typeof runData!=='object' || !('purpose' in runData) || runData.purpose!=='exploratory') throw new Error('该合成基线不能用于正式运行');
  const origin=demoOrigin(process.env.TESTOPS_BASE_URL); await restrictDemo(page,origin);
  await openFixture(page,origin+(process.env.DEMO_PIXEL_COVER==='1'?'/#letter-cover':'/'));
  const button=page.getByRole('button',{name:'保存设置',exact:true});
  await test.step('实际按钮仍可点击', async()=>{ expect(await probeClickReachability(button)).toBe('reachable'); });
  const refs=new URL('../synthetic-fixtures/',import.meta.url);
  const environment=await environmentFor(page,browser,name);
  const result=verifySyntheticVisualFixture({key,revision,environment,manifest:parse(readFileSync(new URL(name+'.json',refs),'utf8')),image:readFileSync(new URL(name+'.png',refs))});
  if (!result.ok) throw new Error('基线不可用，未执行像素比较：'+result.reason);
  const imageName='save-region-a'+info.retry+'.png';
  const staged=info.snapshotPath(imageName,{kind:'screenshot'});
  mkdirSync(dirname(staged),{recursive:true,mode:0o700});writeFileSync(staged,result.image,{mode:0o600,flag:'wx'});
  const binding=info.outputPath('synthetic-reference.json');
  writeFileSync(binding,JSON.stringify({use:result.use,key,revision,digest:result.digest,bindingDigest:result.bindingDigest,project:name})+'\n',{mode:0o600,flag:'wx'});
  await info.attach('synthetic-reference',{path:binding,contentType:'application/json'});
  await test.step('区域像素与核验过的合成参考一致',async()=>{
    await expect(button).toHaveScreenshot(imageName,{animations:'disabled',caret:'hide',scale:'css',maxDiffPixels:0,threshold:0,timeout:1800});
  });
});
