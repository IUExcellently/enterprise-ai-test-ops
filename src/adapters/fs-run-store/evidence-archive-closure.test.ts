import { chmodSync, copyFileSync, cpSync, linkSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { RUN_ID, RUN_DIR, VALID_DIR } from '../../core/assets/__fixtures__/helpers.js';
import { copySyntheticArchive } from './evidence-archive.js';
import { rehearseFormalClosure } from './evidence-archive-closure.js';
const temps: string[] = [];
afterEach(() => { for (const p of temps.splice(0)) rmSync(p,{ recursive:true, force:true }); });
function fixture() {
  const base = mkdtempSync(join(realpathSync(tmpdir()), 'testops-closure-')); temps.push(base);
  const root = join(base, RUN_ID); cpSync(join(VALID_DIR, RUN_DIR), root, {recursive:true});
  for (const [folder,id] of [['requirements','req-login'],['acceptance-criteria','ac-login-001']] as const)
    copyFileSync(join(VALID_DIR,folder,id+'.yaml'),join(root,'snapshot',id+'@1.yaml'));
  function protect(p:string) { chmodSync(p,0o700); for(const n of readdirSync(p)) if(statSync(join(p,n)).isDirectory()) protect(join(p,n)); }
  protect(root); return root;
}
it('正式单次合成运行和附件闭合；归档保留原名，移走源后独立恢复并逐件复验', () => {
  const root = fixture(), result = rehearseFormalClosure(root);
  expect(result.copyReady).toBe(true);
  const archive = root+'-archive', restored = root+'-restore';
  copySyntheticArchive('archive',root,archive,result.manifest,result.fingerprint);
  expect(()=>copySyntheticArchive('archive',root,archive,result.manifest,result.fingerprint)).toThrow();
  expect(result.entries.some(e=>e.path.endsWith('submit.png') && e.size===68)).toBe(true);
  expect(rehearseFormalClosure(root,result.closureDigest)).toEqual(result);
  expect(()=>rehearseFormalClosure(root,'wrong')).toThrow();
  renameSync(root,root+'-moved');
  copySyntheticArchive('restore',archive,restored,result.manifest,result.fingerprint);
  expect(rehearseFormalClosure(join(restored,'data'),result.closureDigest)).toEqual(result);
  for (const e of result.entries) expect(readFileSync(join(restored,'data',e.path))).toEqual(readFileSync(join(root+'-moved',e.path)));
  expect(()=>copySyntheticArchive('restore',archive,restored,result.manifest,result.fingerprint)).toThrow();
});
it.each(['missing','changed','extra','hardlink','snapshot','running'])('拒绝不完整或未知副本 %s', fault=>{
  const root = fixture(), shot=join(root,'artifacts','exe-01jf3k8zaa4w7m2n5p6r8t0v1a','attempt-1','submit.png');
  if(fault==='missing') unlinkSync(shot);
  if(fault==='changed') writeFileSync(shot,Buffer.alloc(68));
  if(fault==='extra') writeFileSync(join(root,'unknown.txt'),'x');
  if(fault==='hardlink') linkSync(shot,join(root,'artifacts','extra'));
  if(fault==='snapshot') unlinkSync(join(root,'snapshot','req-login@1.yaml'));
  if(fault==='running') { const f=join(root,RUN_ID+'.json'); writeFileSync(f,readFileSync(f,'utf8').replace('"completed"','"running"')); }
  expect(()=>rehearseFormalClosure(root)).toThrow();
});
