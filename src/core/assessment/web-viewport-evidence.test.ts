import { expect,it } from 'vitest';
import type { Evidence } from '../assets/index.js';
import { checkWebViewportEvidence } from './web-viewport-evidence.js';

const run='run-01jf3k8z9q4w7m2n5p6r8t0v1x';
const cfg=['web-1280x900','web-375x900'];
const rows=[{configuration:cfg[0]!,executionId:'exe-desktop',attempt:1,status:'Passed'},
  {configuration:cfg[1]!,executionId:'exe-narrow',attempt:1,status:'Passed'}] as const;
const receipt:Evidence={
  schemaVersion:1,kind:'Evidence',id:'ev-01jf3k8zac4w7m2n5p6r8t0v1c',run:{id:run},execution:{id:'exe-desktop'},attempt:1,
  createdAt:'2026-12-10T00:00:00Z',recordedBy:{type:'program',id:'fixture'},
  description:'Playwright 附件 declarative-web-observations（已按规则脱敏）',type:'other',nature:'derived',
  location:{path:'artifacts/observations.json'},mediaType:'application/json',classification:'confidential',
  redaction:{status:'redacted',method:'fixture'},digest:'sha256:'+'a'.repeat(64),size:100,
};
const narrow:Evidence={...receipt,id:'ev-01jf3k8zac4w7m2n5p6r8t0v1d',execution:{id:'exe-narrow'}};
it('每个视口都必须有自己尝试的完整观测，另一视口不能代签',()=>{
  expect(checkWebViewportEvidence(run,cfg,rows,[receipt,narrow]).eligible).toBe(true);
  expect(checkWebViewportEvidence(run,cfg,rows,[receipt]).claims[1]).toMatchObject({observation:'missing',ready:false});
  expect(checkWebViewportEvidence(run,cfg,rows,[receipt,{...narrow,attempt:2}]).eligible).toBe(false);
  expect(checkWebViewportEvidence(run,cfg,rows,[receipt,narrow,narrow]).eligible).toBe(false);
  expect(checkWebViewportEvidence(run,cfg,rows.slice(0,1),[receipt,narrow]).claims[1]?.status).toBe('Not Run');
});
it('可核验失败截图不能放行实际失败；错视口、公开或缺失截图不算证据',()=>{
  const failed=[rows[0],{...rows[1],status:'Failed' as const}];
  const screenshot:Evidence={...narrow,id:'ev-01jf3k8zac4w7m2n5p6r8t0v1e',description:'Playwright 附件 approved-web-failure',
    type:'screenshot',nature:'raw',mediaType:'image/png',redaction:{status:'unredacted'}};
  const result=checkWebViewportEvidence(run,cfg,failed,[receipt,narrow,screenshot]);
  expect(result.eligible).toBe(false);
  expect(result.claims[1]).toMatchObject({status:'Failed',failureScreenshot:'verified-metadata'});
  expect(checkWebViewportEvidence(run,cfg,failed,[receipt,narrow,{...screenshot,execution:{id:'exe-desktop'}}]).claims[1]?.failureScreenshot).toBe('missing');
  expect(checkWebViewportEvidence(run,cfg,failed,[receipt,narrow,{...screenshot,classification:'public'}]).claims[1]?.failureScreenshot).toBe('missing');
});
