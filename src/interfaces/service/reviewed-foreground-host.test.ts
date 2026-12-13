import {chmodSync,mkdirSync,mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {it,expect} from 'vitest';
import {inspectProvisionedDeployment} from './reviewed-deployment.js';
import {digestTableBytes} from '../../core/table-intake/review.js';
import {inspectForegroundHostConfig,startReviewedForegroundHost} from './reviewed-foreground-host.js';

it('配置只接受独立摘要、私有文件和不相交目录，自报任务不能生成端点',async()=>{
  const dir=realpathSync.native(mkdtempSync(join(tmpdir(),'host-c-'))),service=join(dir,'service'),ledger=join(dir,'ledger'),path=join(dir,'host.json');
  try{
    mkdirSync(service,{mode:0o700});mkdirSync(ledger,{mode:0o700});
    const c={version:1,directory:service,ledgerRoot:ledger,ttlMs:1000,batchReviewerDigest:'sha256:'+'a'.repeat(64)};
    const save=(v:object)=>{const b=Buffer.from(JSON.stringify(v));writeFileSync(path,b,{mode:0o600});return digestTableBytes(b);};
    const digest=save(c);
    expect(inspectForegroundHostConfig(path,digest)).toMatchObject({ttlMs:1000});
    expect(()=>inspectForegroundHostConfig(path,'bogus')).toThrow();
    await expect(startReviewedForegroundHost(path,digest,{} as never)).rejects.toThrow();
    expect(()=>inspectForegroundHostConfig(path,save({...c,ledgerRoot:service}))).toThrow();
    expect(()=>inspectForegroundHostConfig(path,save({...c,script:'not-allowed'}))).toThrow();
    save(c);chmodSync(path,0o644);expect(()=>inspectForegroundHostConfig(path,digest)).toThrow();
    const dep={serviceUid:501,reviewerUid:502,clientUid:503,serviceRoot:service,reviewRoot:ledger,clientRoot:join(dir,'missing')};
    expect(inspectProvisionedDeployment(dep)).toMatchObject({status:'blocked-missing-or-mismatched-provisioning',productionTrustEstablished:false});
    expect(()=>inspectProvisionedDeployment({...dep,clientUid:501})).toThrow();
  }finally{rmSync(dir,{recursive:true,force:true});}
});
