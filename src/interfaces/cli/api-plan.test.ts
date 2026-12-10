import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const bin = fileURLToPath(new URL('../../../bin/testops.js', import.meta.url));

it('只读 API 计划从真实入口完成独立会议室对照，摘要变化零请求，不把观测当正式门禁', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'testops-api-rooms-'));
  const file = join(dir,'rooms.json');
  const hops: string[] = [];
  let occupied = false;
  let redirect = false;
  const server = createServer((req,res) => {
    hops.push((req.method ?? '?') + ' ' + (req.url ?? '?'));
    if (redirect) { res.writeHead(302, { location: '/not-permitted' }).end(); return; }
    res.writeHead(200,{'content-type':'application/json'}).end(JSON.stringify({
      available: !occupied, internalLabel: 'must-not-copy-private-fixture-field',
    }));
  });
  try {
    await new Promise<void>((ok,ko) => {server.once('error',ko);server.listen(0,'127.0.0.1',ok);});
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('会议室合成应用未启动');
    const plan = JSON.stringify({version:1,target:'http://127.0.0.1:'+address.port+'/',
      steps:[{id:'rooms-available',path:'/api/rooms/overview',expect:{status:200,json:{field:'available',value:true}}}]});
    writeFileSync(file,plan);
    const cli = (args:string[]) => new Promise<{code:number;stdout:string}>((ok,ko) => {
      execFile(process.execPath,[bin,'api-plan',file,...args], {cwd:dir,timeout:15000},(err,stdout) => {
        if (err && typeof err.code !== 'number') {ko(new Error(err.message));return;}
        ok({code:typeof err?.code==='number'?err.code:0,stdout});
      });
    });
    const p = await cli(['--preview']);
    expect(p.code,p.stdout).toBe(0);
    const review = JSON.parse(p.stdout) as {sha256:string;executed:boolean;outcome:string};
    expect(review.executed).toBe(false);
    expect(hops).toEqual([]);
    writeFileSync(file,plan+'\n');
    const changed = await cli(['--approved-sha256',review.sha256]);
    expect(changed.code).toBe(1);
    expect(changed.stdout).toContain('digest-mismatch');
    expect(hops).toEqual([]);
    writeFileSync(file,plan);
    for (const [state,outcome] of [[false,'passed'],[true,'failed'],[false,'passed']] as const) {
      occupied = state;
      const result = await cli(['--approved-sha256',review.sha256]);
      expect(result.code).toBe(state?1:0);
      expect(JSON.parse(result.stdout)).toMatchObject({outcome,qualityGate:'not-assessed',steps:[{httpStatus:200,jsonMatched:!state}]});
      expect(result.stdout).not.toContain('must-not-copy-private-fixture-field');
    }
    redirect = true;
    const blocked = await cli(['--approved-sha256',review.sha256]);
    expect(blocked.code).toBe(1);
    expect(hops).toEqual(Array<string>(4).fill('GET /api/rooms/overview'));
  } finally {
    await new Promise<void>(ok=>server.close(()=>ok()));
    rmSync(dir,{recursive:true,force:true});
  }
},60000);
