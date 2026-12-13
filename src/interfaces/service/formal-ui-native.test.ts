import {canonicalJson} from '../../core/assets/index.js';
import {generateKeyPairSync,sign,createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,mkdirSync,realpathSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {it,expect,afterEach} from 'vitest';
import {formalUiTestSample} from '../../core/ui-reference/__fixtures__/formal-ui-input.js';
import {reviewedFixtureBytes} from '../../adapters/playwright/reviewed-dispatch-assets.js';
import {digestUiFidelityReference,uiFidelityReviewBytes} from '../../core/ui-reference/fidelity.js';
import {inspectFormalUiComponents,prepareFormalUiPermit,consumeFormalUiPermit,verifyHistoricalFormalUiSignatures} from './formal-ui-permit.js';
import {collectFormalUiNative} from './formal-ui-native.js';
const sha=(s:Uint8Array)=>'sha256:'+createHash('sha256').update(s).digest('hex');
const dirs:string[]=[];afterEach(()=>{while(dirs.length)rmSync(dirs.pop()!,{recursive:true,force:true});});
function setup(){
 const base=realpathSync(mkdtempSync(join(tmpdir(),'formal-ui-engineering-')));dirs.push(base);
 const {entry,plan}=formalUiTestSample(),design=generateKeyPairSync('ed25519'),run=generateKeyPairSync('ed25519'),evidence=generateKeyPairSync('ed25519');
 entry.reference.context.render.browser='chromium-158.0.8127.37';entry.referenceKey=design.publicKey;
 const referenceDigest=digestUiFidelityReference(entry.reference,entry.original);
 entry.referenceSignature=sign(null,uiFidelityReviewBytes(referenceDigest,entry.referenceReviewer),design.privateKey).toString('base64');
 Object.assign(plan,inspectFormalUiComponents(),{referenceDigest,targetDigest:sha(reviewedFixtureBytes('normal','synthetic-personnel-search')),maxDurationMs:30000});
 entry.planBytes=Buffer.from(JSON.stringify(plan));Object.assign(entry.trusted,inspectFormalUiComponents(),{referenceDigest,targetDigest:plan.targetDigest,planDigest:sha(entry.planBytes)});
 const scope={assetsDigest:sha(Buffer.from('assets')),buildDigest:sha(Buffer.from('build')),runId:'run-ui-'+randomUUID(),batchId:'engineering-01',project:'first-party',application:'personnel',gateId:'gate-ui',nonce:randomUUID(),notBefore:new Date(Date.now()-1000).toISOString(),notAfter:new Date(Date.now()+60000).toISOString(),ledgerDirectory:join(base,'ledger'),assetsDirectory:join(base,'assets'),runsDirectory:join(base,'runs')};
 for(const d of [scope.ledgerDirectory,scope.assetsDirectory,scope.runsDirectory])mkdirSync(d,{mode:0o700});
 const trust={runReviewer:'synthetic-engineering-execution',evidenceReviewer:'synthetic-engineering-evidence',runKey:run.publicKey,evidenceKey:evidence.publicKey};
 const raw=prepareFormalUiPermit(entry,scope,trust);
 return {entry,scope,trust,raw,run,evidence,sigs:{run:sign(null,raw.run,run.privateKey).toString('base64'),evidence:sign(null,raw.evidence,evidence.privateKey).toString('base64')}};
}
it('原生 UI 缺独立采证许可、签后改变批次、同钥或重放均失败',()=>{
 const {entry,scope,trust,sigs}=setup();
 expect(()=>consumeFormalUiPermit(entry,scope,trust,{...sigs,evidence:sigs.run})).toThrow();
 expect(()=>consumeFormalUiPermit(entry,{...scope,batchId:'other'},trust,sigs)).toThrow();
 expect(()=>prepareFormalUiPermit(entry,scope,{...trust,evidenceKey:trust.runKey})).toThrow();
 expect(consumeFormalUiPermit(entry,scope,trust,sigs)).toBeGreaterThan(Date.now());
 expect(()=>consumeFormalUiPermit(entry,scope,trust,sigs)).toThrow();
});
it.skipIf(process.env.TESTOPS_NATIVE_UI_ENGINEERING!=='1')('第一方 Chromium 原生沙箱真实测量，不回退保护',async()=>{
 const {entry,scope,trust,sigs}=setup(),r=await collectFormalUiNative(entry,scope,trust,sigs);
 expect((JSON.parse(r.observed.toString()) as {values:[{actual:number}]}).values[0].actual).toBeGreaterThan(0);
},45000);

it('旧执行器的历史双签可验，不能再用作现行执行许可',()=>{
 const {entry,scope,trust,raw,run,evidence}=setup();
 const plan=JSON.parse(Buffer.from(entry.planBytes).toString()) as {executorDigest:string};
 plan.executorDigest=sha(Buffer.from('older-executor'));entry.planBytes=Buffer.from(JSON.stringify(plan));
 entry.trusted={...entry.trusted,executorDigest:plan.executorDigest,planDigest:sha(entry.planBytes)};
 const old=(k:'run'|'evidence')=>{
  const signed=JSON.parse(raw[k].toString()) as {payload:{pins:typeof entry.trusted}};
  signed.payload.pins={...entry.trusted};return sign(null,Buffer.from(canonicalJson(signed)),(k==='run'?run:evidence).privateKey).toString('base64');
 };
 const sig={run:old('run'),evidence:old('evidence')};
 expect(verifyHistoricalFormalUiSignatures(entry,scope,trust,sig).run.length).toBeGreaterThan(0);
 expect(()=>verifyHistoricalFormalUiSignatures(entry,{...scope,runId:'run-other'},trust,sig)).toThrow();
 expect(()=>consumeFormalUiPermit(entry,scope,trust,sig)).toThrow();
});
