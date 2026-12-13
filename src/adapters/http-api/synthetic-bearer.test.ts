import {randomBytes} from 'node:crypto';
import {createServer} from 'node:https';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it} from 'vitest';
import {prepareSyntheticBearerScope,readSyntheticBearer} from './synthetic-bearer.js';

const base={origin:'https://127.0.0.1:21872',caPem:'-----BEGIN CERTIFICATE-----',taskId:'run-synthetic',secretRef:'synthetic-ref-demo'};
it('预审不取材料；不允许明文、任意主机、非法引用或扩大预算',async()=>{
  const bound=prepareSyntheticBearerScope(base);
  expect(bound).toEqual({origin:base.origin,taskId:base.taskId,secretRef:base.secretRef,operation:'auth-status'});
  let reads=0;
  for(const wrong of [{origin:base.origin.replace('https','http')},{origin:'https://localhost:21872'},{secretRef:'other'},{timeoutMs:6000}]){
    await expect(readSyntheticBearer({...base,...wrong},()=>{reads++;})).rejects.toThrow();
  }
  await expect(readSyntheticBearer({...base,signal:AbortSignal.abort()},()=>{reads++;})).rejects.toThrow();
  expect(reads).toBe(0);
});
it.skipIf(process.env.TESTOPS_SYNTHETIC_BEARER_SMOKE!=='1')('独立合成 HTTPS 仅按任务引用发送一次 Bearer；凭证回显和跳转不泄漏标记',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'testops-synthetic-auth-'));
  try{
    execFileSync('openssl',['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=synthetic-only',
      '-addext','subjectAltName=IP:127.0.0.1','-keyout',join(dir,'test.key'),'-out',join(dir,'test.crt')],{stdio:'ignore',timeout:10000});
    const caPem=await readFile(join(dir,'test.crt'),'utf8'),token='synthetic-'+randomBytes(16).toString('hex');
    let hits=0,valid=0;const paths:string[]=[];
    const server=createServer({key:await readFile(join(dir,'test.key')),cert:caPem},(req,res)=>{
      hits++;paths.push(req.url??'');
      const accepted=req.url==='/synthetic/auth-status'&&req.method==='GET'&&req.headers.authorization==='Bearer '+token;
      if(accepted)valid++;
      res.setHeader('content-type','application/json');
      if(hits===2){res.writeHead(302,{location:'/never-requested'});res.end();return;}
      if(hits===3){res.end(JSON.stringify({accepted,echo:token}));return;}
      res.end(JSON.stringify({accepted}));
    });
    try{
      await new Promise<void>((yes,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',yes);});
      const addr=server.address();if(!addr||typeof addr==='string')throw Error('no-listener');
      const opts={...base,caPem,origin:'https://127.0.0.1:'+addr.port};
      const get=()=>readSyntheticBearer(opts,binding=>binding.taskId===opts.taskId&&binding.secretRef===opts.secretRef&&binding.origin===opts.origin?token:undefined);
      expect(await get()).toEqual({status:200,accepted:true});
      await expect(get()).rejects.toThrow('independent-read:status');
      await expect(get()).rejects.toThrow('independent-read:auth-response');
      await expect(readSyntheticBearer(opts,()=>{throw Error(token);})).rejects.toThrow(/^independent-read:credential-unavailable$/);
      expect(hits).toBe(3);expect(valid).toBe(3);expect(new Set(paths)).toEqual(new Set(['/synthetic/auth-status']));
    }finally{await new Promise<void>((yes,no)=>{server.close(err=>err?no(err):yes());server.closeAllConnections();});}
  }finally{await rm(dir,{recursive:true,force:true});}
});
