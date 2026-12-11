import { mkdtemp, realpath, rm, readFile, writeFile, unlink, symlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it } from 'vitest';
import { createTableLedger, openTableLedger } from './ledger.js';

const h='sha256:'+'a'.repeat(64);
const b={batchId:'batch-1',sourceDigest:h,mappingDigest:h,assetsDigest:h,scriptDigest:h,executorDigest:h,environmentDigest:h,browserDigest:h,authorizationDigest:h};
const p={reviewDigest:h,cases:[{id:'first',dependsOn:[],units:2},{id:'dependent',dependsOn:['first'],units:1},{id:'other',dependsOn:[],units:1}],maxCases:3,maxUnits:3};
const proof={runId:'run-1',runDigest:h,evidenceRefs:['evidence-1']};
const roots:string[]=[];
async function root(){const dir=await realpath(await mkdtemp(join(tmpdir(),'ai-table-ledger-')));roots.push(dir);return dir;}
afterEach(async()=>{for(const dir of roots.splice(0))await rm(dir,{recursive:true,force:true});});
it('分进程边界重新打开，保留正式引用、依赖失败与剩余预算，不重复完成',async()=>{
  const dir=await root(),a=await createTableLedger(dir,b,p),s=await a.reserve((await a.read()).head,'run-1');
  const resumed=await openTableLedger(dir,b,p);
  await expect(resumed.finish(s.head,'first','passed',{...proof,runId:'run-other'})).rejects.toThrow();
  await expect(resumed.finish(s.head,'first','passed')).rejects.toThrow();
  const finished=await resumed.finish(s.head,'first','failed',proof);
  expect((await resumed.finish(s.head,'first','failed',proof)).head).toBe(finished.head);
  expect(finished.rows.map(r=>r.state)).toEqual(['failed','dependency-blocked','pending']);
  await expect(resumed.reserve(finished.head,'run-1')).rejects.toThrow();
  const next=await resumed.reserve(finished.head,'run-2');expect(next.id).toBe('other');
  expect(next.history[1]?.event).toMatchObject({op:'reserve',runId:'run-1'});
  expect(next.history[2]?.event).toMatchObject({op:'finish',proof});
});
it('竞争同一预留只有一个调用者获得执行权；恢复在途后禁止重放',async()=>{
  const dir=await root(),a=await createTableLedger(dir,b,p),c=await openTableLedger(dir,b,p),head=(await a.read()).head;
  const race=await Promise.allSettled([a.reserve(head,'run-a'),c.reserve(head,'run-b')]);
  expect(race.filter(r=>r.status==='fulfilled')).toHaveLength(1);
  await expect(a.reserve(head)).rejects.toThrow();
  const s=await c.recover((await c.read()).head);
  expect(s.rows.map(x=>x.state)).toEqual(['indeterminate','stopped','stopped']);
  expect((await a.reserve(s.head)).id).toBeNull();expect((await a.recover(s.head)).head).toBe(s.head);
});
it('输入、授权、计划变化和不安全目录均拒绝，恢复不创建新批次',async()=>{
  const dir=await root();await expect(openTableLedger(dir,b,p)).rejects.toThrow();
  await createTableLedger(dir,b,p);await expect(createTableLedger(dir,b,p)).rejects.toThrow();
  await expect(openTableLedger(dir,{...b,authorizationDigest:'sha256:'+'b'.repeat(64)},p)).rejects.toThrow();
  await expect(openTableLedger(dir,b,{...p,maxUnits:4})).rejects.toThrow();
  await expect(createTableLedger(dir,{...b,batchId:'../bad'},p)).rejects.toThrow();
  await symlink(join(dir,b.batchId),join(dir,'other'));await expect(openTableLedger(dir,{...b,batchId:'other'},p)).rejects.toThrow();
});
it('写入中断留下半个槽位或已写内容被破坏时均拒绝续跑',async()=>{
  const dir=await root(),a=await createTableLedger(dir,b,p);
  await a.reserve((await a.read()).head,'run-test');
  const slot=join(dir,b.batchId,'0001.entry');const orig=await readFile(slot,'utf8');
  await writeFile(slot,orig.replace('"id":"first"','"id":"other"'));await expect(a.read()).rejects.toThrow();
  await writeFile(slot,orig);await unlink(slot);await expect(a.read()).rejects.toThrow();
});
it('独立保存的头摘要可识别整个尾槽缺失；预算随预留消耗而非随结果退款',async()=>{
  const dir=await root(),a=await createTableLedger(dir,b,p),s=await a.reserve((await a.read()).head,'run-a');
  expect((await a.read(s.head)).budget).toEqual({consumedCases:1,remainingCases:2,consumedUnits:2,remainingUnits:1});
  expect(s.recovery).toBe('reconcile-in-flight');
  await unlink(join(dir,b.batchId,'0001.entry'));await unlink(join(dir,b.batchId,'0001.witness'));
  await expect(a.read(s.head)).rejects.toThrow('stale-ledger-head');
});
