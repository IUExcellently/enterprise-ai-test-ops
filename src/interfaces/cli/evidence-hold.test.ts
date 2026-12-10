import { execFile } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { contentDigest } from '../../core/assets/digest.js';

const bin=fileURLToPath(new URL('../../../bin/testops.js',import.meta.url));
const fixture=fileURLToPath(new URL('../../core/assets/__fixtures__/valid/',import.meta.url));
const runId='run-01jf3k8z9q4w7m2n5p6r8t0v1x';
const first='exe-01jf3k8zaa4w7m2n5p6r8t0v1a.json';
const holdFile='.testops-evidence-hold';

function cli(args:string[]) {
  return new Promise<{code:number;out:string}>((ok,bad)=>execFile(process.execPath,[bin,...args,'--json'],{timeout:8000},(err,out)=>{
    if (err && typeof err.code!=='number') {bad(new Error(err.message,{cause:err}));return;}
    ok({code:typeof err?.code==='number'?err.code:0,out});
  }));
}

it.skipIf(process.platform==='win32')('独立 CLI 预演与持久登记：可重试、拒绝覆盖和损坏，并保留原始运行',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'testops-local-hold-')));
  const run=join(root,runId);
  try {
    cpSync(join(fixture,'runs',runId),run,{recursive:true});
    cpSync(join(fixture,'acceptance-criteria','ac-login-001.yaml'),join(run,'snapshot','ac-login-001@1.yaml'));
    cpSync(join(fixture,'requirements','req-login.yaml'),join(run,'snapshot','req-login@1.yaml'));
    const approved={status:'approved',approval:{by:{type:'human',id:'fixture-reviewer'},at:'2026-12-01T00:00:00Z',scope:'single'}};
    const gate={schemaVersion:1,kind:'QualityGatePolicy',id:'gate-release',version:1,title:'合成保留验证',
      rules:[{id:'pass',type:'status-limit',level:'blocking',params:{status:'Failed',max:0}}],
      origin:{method:'manual',createdBy:{type:'human',id:'fixture-author'},createdAt:'2026-11-30T00:00:00Z'},review:approved};
    rmSync(join(run,'snapshot','gate-release@1.yaml'));
    writeFileSync(join(run,'snapshot','gate-release@1.json'),JSON.stringify(gate));
    const manifestPath=join(run,runId+'.json');
    const manifest=JSON.parse(readFileSync(manifestPath,'utf8')) as {
      startedAt:string;finishedAt:string;baseline:{qualityGatePolicy:{digest:string}},
    };
    manifest.startedAt=new Date(manifest.startedAt).toISOString();
    manifest.finishedAt=new Date(manifest.finishedAt).toISOString();
    manifest.baseline.qualityGatePolicy.digest=contentDigest(gate);
    writeFileSync(manifestPath,JSON.stringify(manifest));
    const execution=join(run,'executions',first);
    const doc=JSON.parse(readFileSync(execution,'utf8')) as {status:string;attempts:{number:number;status:string;startedAt:string;finishedAt:string;steps:unknown[]}[]};
    const initial=doc.attempts[0]!, recovered=doc.attempts[1]!;
    doc.status='Passed';
    doc.attempts=[{...recovered,number:1,finishedAt:initial.finishedAt,startedAt:'2026-12-05T01:01:00Z'}];
    writeFileSync(execution,JSON.stringify(doc));
    const metadata=join(run,'evidence',readdirSync(join(run,'evidence'))[0]!);
    const ev=JSON.parse(readFileSync(metadata,'utf8')) as {createdAt:string;retainUntil?:string;location:{path:string}};
    ev.createdAt=new Date(ev.createdAt).toISOString();
    ev.retainUntil='2026-12-06T00:00:00Z';
    writeFileSync(metadata,JSON.stringify(ev));
    const artifact=join(run,ev.location.path);
    const original=new Map([manifestPath,execution,metadata,artifact].map(f=>[f,readFileSync(f)]));
    const prior=await cli(['evidence-retention',run]);
    expect(prior.code,prior.out).toBe(0);
    expect(JSON.parse(prior.out)).toMatchObject({dueCount:1,persistentHold:{status:'not-recorded'},dispositionAuthorized:false});
    const dry=await cli(['evidence-hold',run,'--reason','audit']);
    expect(dry.code,dry.out).toBe(0);
    expect(dry.out).toContain('review-only');
    expect(readdirSync(run)).not.toContain(holdFile);
    const apply=['evidence-hold',run,'--reason','audit','--apply'];
    const races=await Promise.all([cli(apply),cli(apply)]);
    expect(races.filter(r=>r.out.includes('"created"'))).toHaveLength(1);
    const idem=await cli(apply);
    expect(idem.code,idem.out).toBe(0);
    expect(idem.out).toContain('already-held');
    const preview=await cli(['evidence-retention',run]);
    expect(JSON.parse(preview.out)).toMatchObject({dueCount:0,lockRegistry:'not-verified',persistentHold:{status:'held',reason:'audit'},
      dispositionAuthorized:false,items:[{state:'persistent-hold'}]});
    const changed=await cli(['evidence-hold',run,'--reason','triage','--apply']);
    expect(changed.code).toBe(1);
    expect(changed.out).toContain('hold-conflict');
    const sidecar=join(run,holdFile);
    writeFileSync(sidecar,'{"not":"verified"}');
    const bad=await cli(['evidence-retention',run]);
    expect(JSON.parse(bad.out)).toMatchObject({dueCount:0,persistentHold:{status:'unverified'},items:[{state:'lock-unverified'}]});
    const blocked=await cli(apply);
    expect(blocked.code).toBe(1);
    expect(readFileSync(sidecar,'utf8')).toBe('{"not":"verified"}');
    for(const [path,bytes] of original) expect(readFileSync(path)).toEqual(bytes);
  } finally {rmSync(root,{recursive:true,force:true});}
},25000);
