import { fileLink } from '../../../scripts/lib/test-link-fixtures.js';
import * as policy from '../../core/evidence-budget/index.js';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EvidencePlan } from '../../core/run/index.js';
import { hashFile } from '../fs-asset-source/index.js';
import { RunDirectoryExistsError, RunStore } from './store.js';

let tmp: string;
beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), 'aitestops-store-'));
});
afterEach(() => rmSync(tmp, { recursive: true, force: true }));

const RUN = 'run-01jf3k8z9q4w7m2n5p6r8t0v1x';
const messageOf = (r: object): string => ('message' in r && typeof r.message === 'string' ? r.message : '');
const plan = (source: EvidencePlan['source'], path = 'artifacts/exe-x/a1/1-shot.png'): EvidencePlan => ({
    schemaVersion: 1,
    kind: 'Evidence',
    id: 'ev-01jf3k8z9q4w7m2n5p6r8t0v1a',
    run: { id: RUN },
    type: 'screenshot',
    nature: 'raw',
    createdAt: '2026-12-09T10:00:00Z',
    recordedBy: { type: 'program', id: 'ai-testops' },
    location: { path },
    mediaType: 'image/png',
    redaction: { status: 'unredacted' },
    classification: 'confidential',
    source,
});

describe('运行目录', () => {
  it('运行目录已存在时拒绝，已有文件不变', () => {
    const store = RunStore.create(join(tmp, 'runs'), RUN);
    store.writeNew('a.json', '1');
    expect(() => RunStore.create(join(tmp, 'runs'), RUN)).toThrow(RunDirectoryExistsError);
    expect(readFileSync(join(store.dir, 'a.json'), 'utf8')).toBe('1');
  });

  it('只新建不覆盖；运行清单通过改名替换', () => {
    const store = RunStore.create(join(tmp, 'runs'), RUN);
    store.writeNew('x/a.json', '1');
    expect(() => store.writeNew('x/a.json', '2')).toThrow();
    store.replace('m.json', 'v1');
    store.replace('m.json', 'v2');
    expect(readFileSync(join(store.dir, 'm.json'), 'utf8')).toBe('v2');
  });

  it.skipIf(process.platform === 'win32')('目录与文件只允许当前用户访问', () => {
    const store = RunStore.create(join(tmp, 'runs'), RUN);
    store.writeNew('x/a.json', '1');
    expect(statSync(store.dir).mode & 0o777).toBe(0o700);
    expect(statSync(join(store.dir, 'x/a.json')).mode & 0o777).toBe(0o600);
  });
});

describe('证据写入', () => {
  it('摘要与大小来自运行目录中的实际文件', () => {
    const out = join(tmp, 'out');
    mkdirSync(out);
    writeFileSync(join(out, 'shot.png'), Buffer.from([1, 2, 3, 4]));
    const store = RunStore.create(join(tmp, 'runs'), RUN);
    const ev = store.storeEvidence(plan({ kind: 'file', path: join(out, 'shot.png') }), out);
    expect('digest' in ev).toBe(true);
    if (!('digest' in ev)) return;
    expect({ size: ev.size, digest: ev.digest }).toEqual(hashFile(join(store.dir, ev.location.path)));
    expect(ev).not.toHaveProperty('source');
  });

  it('正式 Web 只写通过字节守卫的同一份内容，拒绝的附件不创建正式文件', () => {
    const out = join(tmp, 'out');
    mkdirSync(out);
    const f=join(out,'staged.png');
    writeFileSync(f,'假 PNG 或超范围附件');
    const store=RunStore.create(join(tmp,'runs'),RUN);
    const ev=plan({kind:'file',path:f});
    expect(messageOf(store.storeEvidence(ev,out,raw=>raw.equals(Buffer.from('allowed'))))).toContain('白名单');
    expect(()=>readFileSync(join(store.dir,ev.location.path))).toThrow();
    writeFileSync(f,'allowed');
    expect(store.storeEvidence(ev,out,raw=>raw.equals(Buffer.from('allowed')))).toHaveProperty('digest');
    expect(readFileSync(join(store.dir,ev.location.path),'utf8')).toBe('allowed');
  });

  it('输出目录之外的附件不被采集', () => {
    const out = join(tmp, 'out');
    mkdirSync(out);
    writeFileSync(join(tmp, 'secret.txt'), 'x');
    const store = RunStore.create(join(tmp, 'runs'), RUN);
    expect(messageOf(store.storeEvidence(plan({ kind: 'file', path: join(tmp, 'secret.txt') }), out))).toContain('之外');
  });

  it('文件符号链接不被采集', (ctx) => {
    const out = join(tmp, 'out');
    mkdirSync(out);
    writeFileSync(join(tmp, 'secret.txt'), 'x');
    fileLink(ctx, join(tmp, 'secret.txt'), join(out, 'link.png'));
    const store = RunStore.create(join(tmp, 'runs'), RUN);
    expect(messageOf(store.storeEvidence(plan({ kind: 'file', path: join(out, 'link.png') }, 'artifacts/b.png'), out))).toContain('不是普通文件');
  });

  it('同一位置不会被第二份证据覆盖', () => {
    const store = RunStore.create(join(tmp, 'runs'), RUN);
    expect('digest' in store.storeEvidence(plan({ kind: 'text', text: 'a' }, 'artifacts/l.log'), tmp)).toBe(true);
    expect(messageOf(store.storeEvidence(plan({ kind: 'text', text: 'b' }, 'artifacts/l.log'), tmp))).toContain('EEXIST');
    expect(readFileSync(join(store.dir, 'artifacts/l.log'), 'utf8')).toBe('a');
  });
});

it('缩小剩余预算后实测同一运行的累计入库；拒绝不消耗余额，不覆盖先前的证据', () => {
  const admission = policy.evidenceAdmission;
  const probe = vi.spyOn(policy,'evidenceAdmission').mockImplementation((type,bytes,used)=>admission(type,bytes,used+512*1024*1024-5));
  try {
    const store=RunStore.create(join(tmp,'runs'),RUN);
    const save=(text:string,path:string)=>store.storeEvidence(plan({kind:'text',text},'artifacts/'+path),tmp);
    expect(save('甲','first')).toHaveProperty('size',3);
    expect(messageOf(save('abc','reject'))).toContain('累计');
    expect(save('ok','last')).toHaveProperty('size',2);
    expect(messageOf(save('z','over'))).toContain('累计');
    expect(readFileSync(join(store.dir,'artifacts/first'),'utf8')).toBe('甲');
  } finally { probe.mockRestore(); }
});
