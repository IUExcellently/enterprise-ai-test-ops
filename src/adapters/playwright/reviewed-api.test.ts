import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtempSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { expect,it } from 'vitest';
import type { BookingReceipt } from './reviewed-api-contract.js';
import { bookingOrigin,validReceipt } from './reviewed-api-contract.js';
import { makeReviewedBookingTemplates } from './reviewed-api.js';

const root=fileURLToPath(new URL('../../../',import.meta.url));
const adapterPath=join(root,'dist/adapters/playwright/reviewed-api.js');
const exec=promisify(execFile);
it('仅接受严格环回地址和固定公开协议，不接受开放数据字段',()=>{
  expect(bookingOrigin('http://127.0.0.1:12345/')).toBe('http://127.0.0.1:12345');
  for(const v of ['http://127.0.0.1:80','http://127.0.0.1:12345/?private=1','http://localhost:12345'])expect(()=>bookingOrigin(v)).toThrow();
  const doc={version:1,scriptSHA256:'a',outcome:'passed',reason:'ok',requests:[],assertions:[]};
  expect(validReceipt(doc,'a')).toBe(false);
  expect(()=>makeReviewedBookingTemplates({adapterPath,caseId:"tc-a'"})).toThrow();
});

it('专用配置真实执行合成原稿，保留正常、故障、恢复；拒绝脚本漂移与超长响应',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'testops-reviewed-booking-'));
  let mode:'normal'|'fault'|'oversize'='normal';
  let requests=0;
  const server=createServer((_,res)=>{
    requests++;res.writeHead(200,{'content-type':'application/json','set-cookie':'private-fixture'});
    res.end(JSON.stringify({remaining:mode==='fault'?0:1,privateNote:mode==='oversize'?'x'.repeat(17*1024):'DO_NOT_EXPORT_FIXTURE'}));
  });
  try{
    await new Promise<void>((yes,no)=>{server.once('error',no);server.listen(0,'127.0.0.1',yes);});
    const addr=server.address();if(!addr||typeof addr==='string')throw Error('合成端口不可用');
    const origin='http://127.0.0.1:'+addr.port;
    const raw="import assert from 'node:assert/strict'; const r=await fetch(new URL('/api/availability?date=2030-01-31',process.env.APP_ORIGIN),{method:'GET',redirect:'error'});assert.equal(r.status,200);assert.equal((await r.json()).remaining,1);";
    const script=join(dir,'approved-api.mjs'),sha=createHash('sha256').update(raw).digest('hex');
    writeFileSync(script,raw);
    symlinkSync(join(root,'node_modules'),join(dir,'node_modules'),process.platform==='win32'?'junction':'dir');
    const t=makeReviewedBookingTemplates({adapterPath,caseId:'tc-synthetic-stock'});
    writeFileSync(join(dir,'reviewed-api.spec.mjs'),t.wrapper);
    writeFileSync(join(dir,'reviewed-api.config.mjs'),t.config);
    for(const group of ['normal','fault','restored','oversize','drift'] as const){
      mode=group==='fault'?'fault':group==='oversize'?'oversize':'normal';
      const before=requests,output=join(dir,'out-'+group);
      if(group==='drift')writeFileSync(script,raw+'\n');
      let exit=0;
      try{await exec(process.execPath,[join(root,'node_modules/@playwright/test/cli.js'),'test','--config','reviewed-api.config.mjs','--output',output,'--reporter=line'],
        {cwd:dir,env:{PATH:process.env.PATH,HOME:dir,TESTOPS_BASE_URL:origin,TESTOPS_REVIEWED_API_SOURCE_SHA256:sha},timeout:20000});}
      catch(err){exit=(err as {code?:number}).code??-1;}
      expect(exit).toBe(group==='normal'||group==='restored'?0:1);
      expect(requests-before).toBe(group==='drift'?0:1);
      const files=readdirSync(output,{recursive:true,encoding:'utf8'});
      const path=files.find(p=>p.endsWith('reviewed-api-observations.json'));expect(path).toBeDefined();
      const saved=readFileSync(join(output,path!),'utf8');
      expect(saved).not.toMatch(/private-fixture|DO_NOT_EXPORT_FIXTURE|privateNote|2030-01-31/);
      const receipt=JSON.parse(saved) as BookingReceipt;
      expect(validReceipt(receipt,sha)).toBe(true);
      if(group==='drift'||group==='oversize'){
        expect(receipt.outcome).toBe('incomplete');
        expect(receipt.reason).toBe(group==='drift'?'source':'response-limit');
      }else{
        expect(receipt.outcome).toBe(mode==='fault'?'assertion-failed':'passed');
        expect(receipt.requests[0]).toMatchObject({route:'availability',method:'GET',remaining:mode==='fault'?0:1,status:200});
        expect(receipt.assertions[1]).toMatchObject({kind:'equal',passed:mode!=='fault',actual:mode==='fault'?0:1,expected:1});
      }
    }
  }finally{server.closeAllConnections();await new Promise<void>(r=>server.close(()=>r()));rmSync(dir,{recursive:true,force:true});}
},120000);
