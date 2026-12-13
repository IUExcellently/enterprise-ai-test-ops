import {fork} from 'node:child_process';
import {generateKeyPairSync,sign} from 'node:crypto';
import {once} from 'node:events';
import {cpSync,existsSync,mkdirSync,mkdtempSync,symlinkSync,readdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import {expect,it} from 'vitest';
import {canonicalJson} from '../../core/assets/index.js';
import {runReviewedBatchHandoff} from '../cli/reviewed-batch-handoff.js';
import {runReviewedReconciliationReport} from '../cli/reviewed-reconciliation-report.js';
import {callReviewedBatchService} from './reviewed-batch-service.js';
import {readReviewedBatchHandoff,inspectReviewedBatchRecovery,readReviewedReconciliationReport,recordReviewedBatchRecovery} from './reviewed-batch-reconciliation.js';

const enabled=process.platform==='darwin'&&process.env.TESTOPS_REVIEWED_KILL_PROBE==='1';
it.skipIf(!enabled)('专用子进程六处真实强杀，不杀活动浏览器；已完成结果人工补登一次，未知绝不派发',async()=>{
  for(const phase of ['ready','accepted','spent','dispatch','native','settled']){
    const dir=mkdtempSync('/private/tmp/tob-kill-');
    // 冻结这次工程进程实际加载的源码，避免并行开发使执行器摘要在注册与派发之间真实漂移。
    const from=fileURLToPath(new URL('../../../',import.meta.url)),frozen=join(dir,'product');
    mkdirSync(frozen,{mode:0o700});for(const name of ['src','schemas','contracts','types','package.json'])cpSync(join(from,name),join(frozen,name),{recursive:true});
    symlinkSync(join(from,'node_modules'),join(frozen,'node_modules'));
    const script='scripts/__fixtures__/reviewed-batch-kill-worker.mjs';mkdirSync(join(frozen,'scripts','__fixtures__'),{recursive:true});
    cpSync(join(from,script),join(frozen,script));
    const worker=fork(join(frozen,script),[dir,phase],
      {execArgv:['--experimental-transform-types'],stdio:['ignore','ignore','inherit','ipc']});
    const exited=once(worker,'exit');
    try{
      const stop=setTimeout(90000,undefined,{ref:false}).then(()=>{throw Error('worker-ready-timeout');});stop.catch(()=>{});
      const [opts]=await Promise.race([once(worker,'message'),exited.then(a=>{throw Error('worker-exited-'+a.join(','));}),stop]) as [Omit<Parameters<typeof inspectReviewedBatchRecovery>[0],'expectedHead'>];
      expect(await callReviewedBatchService('health',join(dir,'s','endpoint.json'))).toMatchObject({state:'ready'});
      if(phase!=='ready'){
        const submitting=callReviewedBatchService('submit',join(dir,'s','endpoint.json')).catch(()=>null);
        const barrier=phase==='settled'?join(dir,'s','settled.json'):join(dir,'barrier');
        for(let i=0;i<600&&!existsSync(barrier);i++)await setTimeout(50);
        expect(existsSync(barrier)).toBe(true);void submitting;
      }
      expect(worker.kill('SIGKILL')).toBe(true);expect((await exited)[1]).toBe('SIGKILL');
      const base=join(opts.ledgerRoot,opts.batchId),last=existsSync(base)?readdirSync(base).filter(f=>f.endsWith('.entry')).sort().at(-1):null;
      const expectedHead=last?(JSON.parse(readFileSync(join(base,last),'utf8')) as {digest:string}).digest:null;
      const input={...opts,expectedHead},before=await inspectReviewedBatchRecovery(input);
      expect(before.state).toBe(({ready:'not-accepted-here',accepted:'batch-accepted-case-not-reserved',spent:'spent-dispatch-unconfirmed',dispatch:'dispatched-outcome-unknown',native:'native-complete-unreconciled',settled:'native-complete-service-settled'} as Record<string,string>)[phase]);
      expect(before.replayAllowed).toBe(false);expect(before.notice.workerExited).toBe(true);
      const k=generateKeyPairSync('ed25519'),review={trust:{reviewerId:'separate-reconciliation',publicKeyPem:k.publicKey.export({format:'pem',type:'spki'}).toString()},signature:sign(null,Buffer.from(canonicalJson(before.notice)),k.privateKey).toString('base64url')};
      const initial=await readReviewedBatchHandoff(input);
      expect(initial.rows).toHaveLength(1);expect(initial.rows[0]?.source).toBe(phase==='settled'?'original-service':'pending');
      expect(initial.originalReport!==null).toBe(phase==='settled');
      if(phase==='native'){
        expect((await recordReviewedBatchRecovery(input,review)).state).toBe('native-complete-manually-reconciled');
        expect((await inspectReviewedBatchRecovery(input)).state).toBe('manual-marker-present');
        expect(await readReviewedReconciliationReport(input,review.trust)).toMatchObject({state:'native-complete-manually-reconciled',
          batchId:input.batchId,runId:input.runId,outcome:before.notice.outcome,ledgerHead:expectedHead,batchGateUpdated:false,replayAllowed:false});
        const handoff=await readReviewedBatchHandoff(input,review.trust);
        expect(handoff).toMatchObject({originalReport:null,batchGateUpdated:false,replayAllowed:false,rows:[{source:'independent-manual',outcome:before.notice.outcome}]});
        expect((await readReviewedBatchHandoff(input)).rows[0]?.source).toBe('pending');
        const {trust,...locator}=input,files=['locator.json','batch.pub','repair.pub'].map(f=>join(dir,f));
        const contents=[JSON.stringify({version:1,...locator,batchReviewerId:trust.reviewerId,repairReviewerId:review.trust.reviewerId}),trust.publicKeyPem,review.trust.publicKeyPem];
        for(const [i,f] of files.entries())writeFileSync(f,contents[i]!,{flag:'wx',mode:0o600});
        let stdout='',stderr='';const io={stdout:(v:string)=>{stdout+=v;},stderr:(v:string)=>{stderr+=v;}};
        expect(await runReviewedReconciliationReport(files,io)).toBe(0);
        expect(JSON.parse(stdout)).toEqual(await readReviewedReconciliationReport(input,review.trust));expect(stderr).toBe('');
        expect(await runReviewedReconciliationReport([files[0]!,files[1]!,files[1]!],io)).toBe(1);
        const handoffLocator=join(dir,'handoff-locator.json');
        writeFileSync(handoffLocator,JSON.stringify({version:1,directory:input.directory,ledgerRoot:input.ledgerRoot,batchId:input.batchId,expectedHead,batchReviewerId:trust.reviewerId,repairReviewerId:review.trust.reviewerId}),{flag:'wx',mode:0o600});
        stdout='';expect(await runReviewedBatchHandoff([handoffLocator,files[1]!,files[2]!],io)).toBe(0);expect(JSON.parse(stdout)).toEqual(handoff);
        await expect(readReviewedReconciliationReport(input,{...review.trust,publicKeyPem:opts.trust.publicKeyPem})).rejects.toThrow();
      }
      await expect(recordReviewedBatchRecovery(input,review)).rejects.toThrow();
      expect(readdirSync(join(dir,'runs')).length).toBe(['dispatch','native','settled'].includes(phase)?1:0);
      if(process.env.TESTOPS_REVIEWED_KILL_KEEP==='1')process.stdout.write(JSON.stringify({phase,runId:opts.runId,head:expectedHead,state:before.state})+'\n');
    }finally{if(worker.exitCode===null&&worker.signalCode===null)worker.kill('SIGKILL');await exited;rmSync(dir,{recursive:true,force:true});}
  }
},240000);
