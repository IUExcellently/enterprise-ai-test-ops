import { createHash } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { archiveFingerprint } from '../../core/evidence-archive/index.js';
import { copySyntheticArchive } from './evidence-archive.js';

const temp: string[] = [];
afterEach(() => { for (const p of temp.splice(0)) rmSync(p, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'testops-synthetic-')); temp.push(root);
  const s = join(root, 'source'), a = join(root, 'archive'), r = join(root, 'restored');
  mkdirSync(s, { mode: 0o700 }); mkdirSync(join(s, 'ev'), { mode: 0o700 });
  const entries = ['run.json', 'ev/a.bin'].map((path, i) => {
    const b = i ? Buffer.alloc(65537, 197) : Buffer.from('{}');
    writeFileSync(join(s, path), b);
    return { path, digest: 'sha256:' + createHash('sha256').update(b).digest('hex'), size: b.length };
  });
  const m = Buffer.from(JSON.stringify({ version: 1, runId: 'run-' + '0'.repeat(26), sourceDigest: entries[0]!.digest, entries }));
  const h = archiveFingerprint(m);
  return { root, s, a, r, m, h, archive: () => copySyntheticArchive('archive', s, a, m, h), restore: () => copySyntheticArchive('restore', a, r, m, h) };
}
describe.skipIf(process.platform === 'win32')('仅单所有者 POSIX 合成归档', () => {
  it('独占复制、不覆盖，移开源后也能逐字节恢复', () => {
    const f = fixture(); f.archive(); expect(f.archive).toThrow();
    const old = join(f.root, 'offline'); renameSync(f.s, old); f.restore();
    for (const name of ['ev/a.bin', 'run.json']) expect(readFileSync(join(f.r, 'data', name))).toEqual(readFileSync(join(old, name)));
    expect(readFileSync(join(f.r, 'COMPLETE'), 'utf8')).toBe(f.h); expect(f.restore).toThrow();
  });
  it.each(['extra', 'symlink', 'hardlink', 'changed', 'dirlink'])('拒绝不可信源 %s', what => {
    const f = fixture(), p = join(f.s, 'ev', 'a.bin');
    if (what === 'extra') mkdirSync(join(f.s, 'extra'));
    if (what === 'changed') writeFileSync(p, Buffer.alloc(65537));
    if (what === 'hardlink') linkSync(p, join(f.root, 'alias'));
    if (what === 'symlink') { renameSync(p, join(f.root, 'original')); symlinkSync(join(f.root, 'original'), p); }
    if (what === 'dirlink') { renameSync(join(f.s, 'ev'), join(f.root, 'ev')); symlinkSync(join(f.root, 'ev'), join(f.s, 'ev')); }
    expect(f.archive).toThrow(); expect(existsSync(f.a)).toBe(false);
  });
  it.each(['partial', 'digest', 'manifest', 'extra'])('恢复拒绝不完整或被更改的副本 %s', what => {
    const f = fixture(); f.archive();
    if (what === 'partial') unlinkSync(join(f.a, 'COMPLETE'));
    if (what === 'digest') writeFileSync(join(f.a, 'data', 'ev', 'a.bin'), Buffer.alloc(65537));
    if (what === 'manifest') writeFileSync(join(f.a, 'manifest.json'), '{}');
    if (what === 'extra') writeFileSync(join(f.a, 'hidden'), '');
    expect(f.restore).toThrow(); expect(existsSync(f.r)).toBe(false);
  });
  it('拒绝嵌套目标、根别名与错误预期指纹', () => {
    const f = fixture();
    expect(() => copySyntheticArchive('archive', f.s, join(f.s, 'child'), f.m, f.h)).toThrow();
    symlinkSync(f.s, join(f.root, 'alias'));
    expect(() => copySyntheticArchive('archive', join(f.root, 'alias'), f.a, f.m, f.h)).toThrow();
    expect(() => copySyntheticArchive('archive', f.s, f.a, f.m, 'untrusted')).toThrow();
    expect(existsSync(f.a)).toBe(false);
  });
});
