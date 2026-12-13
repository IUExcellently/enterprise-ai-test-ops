import {generateKeyPairSync} from 'node:crypto';
import {mkdirSync,mkdtempSync,readdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {digestTableBytes} from '../../core/table-intake/review.js';
import {runCli} from '../cli/main.js';
import {inspectReviewedHostReadiness} from './reviewed-host-operations.js';

it('独立公钥、私有空目录和未登记批号才能进入待登记，预检不改账本',async()=>{
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'rd-')));
  try{
    const directory=join(root,'s'),ledgerRoot=join(root,'l'),path=join(root,'h.json');
    for(const d of [directory,ledgerRoot])mkdirSync(d,{mode:0o700});
    const key=generateKeyPairSync('ed25519').publicKey;
    const trust={reviewerId:'reviewer',publicKeyPem:key.export({type:'spki',format:'pem'}).toString()};
    const bytes=Buffer.from(JSON.stringify({version:1,directory,ledgerRoot,ttlMs:1234,
      batchReviewerDigest:digestTableBytes(key.export({type:'spki',format:'der'}))}));
    writeFileSync(path,bytes,{mode:0o600});const digest=digestTableBytes(bytes);
    expect(inspectReviewedHostReadiness(path,digest,trust,'batch-a')).toMatchObject({
      status:'ready-for-registration',executionAuthorized:false,changedSystem:false,productionTrustEstablished:false});
    const pub=join(root,'reviewer.pub');writeFileSync(pub,trust.publicKeyPem,{mode:0o600});
    let output='';const io={stdout:(v:string)=>{output+=v;},stderr:()=>{}};
    const cli=()=>runCli(['reviewed-batch','host-readiness',path,digest,pub,'batch-a'],{name:'testops',version:'0.0.0'},io);
    expect(await cli()).toBe(0);expect(JSON.parse(output)).toMatchObject({status:'ready-for-registration'});
    expect(readdirSync(directory)).toEqual([]);expect(readdirSync(ledgerRoot)).toEqual([]);
    const other={...trust,publicKeyPem:generateKeyPairSync('ed25519').publicKey.export({type:'spki',format:'pem'}).toString()};
    expect(inspectReviewedHostReadiness(path,digest,other,'batch-a')).toMatchObject({status:'blocked',reviewerMatches:false});
    expect(()=>inspectReviewedHostReadiness(path,digest,trust,'not a batch')).toThrow();
    symlinkSync('absent',join(ledgerRoot,'registered-batch-a.json'));
    expect(inspectReviewedHostReadiness(path,digest,trust,'batch-a')).toMatchObject({status:'blocked',alreadyRegistered:true});
    output='';expect(await cli()).toBe(1);expect(JSON.parse(output)).toMatchObject({alreadyRegistered:true});
    writeFileSync(join(directory,'old'),'保留');
    expect(inspectReviewedHostReadiness(path,digest,trust,'batch-b')).toMatchObject({status:'blocked',directoryEmpty:false});
    expect(readdirSync(directory)).toEqual(['old']);expect(readdirSync(ledgerRoot)).toEqual(['registered-batch-a.json']);
  }finally{rmSync(root,{recursive:true,force:true});}
});
