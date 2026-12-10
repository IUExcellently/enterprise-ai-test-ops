import { chmodSync, existsSync, linkSync, lstatSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readEvidenceHold, registerEvidenceHold } from './evidence-hold.js';

describe.skipIf(process.platform === 'win32')('本地证据保留锁存储', () => {
  let dir: string, file: string;
  const record = { version: 1, runId: 'run-01j00000000000000000000000', snapshotDigest: 'sha256:' + 'a'.repeat(64), reason: 'audit' } as const;
  beforeEach(() => {
    dir = mkdtempSync(join(realpathSync(tmpdir()), 'testops-hold-test-'));
    file = join(dir, '.testops-evidence-hold');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  it('记录仅写一次；相同请求幂等，冲突保留原件', () => {
    expect(readEvidenceHold(dir)).toBeNull();
    expect(registerEvidenceHold(dir, record)).toBe('created');
    const st = lstatSync(file, { bigint: true });
    expect(st.mode & 0o777n).toBe(0o600n);
    expect(readEvidenceHold(dir)).toEqual(record);
    expect(registerEvidenceHold(dir, record)).toBe('already-held');
    expect(() => registerEvidenceHold(dir, { ...record, reason: 'triage' })).toThrow();
    const end = lstatSync(file, { bigint: true });
    expect([end.ino, end.mtimeNs, end.ctimeNs]).toEqual([st.ino, st.mtimeNs, st.ctimeNs]);
    expect(readdirSync(dir)).toEqual(['.testops-evidence-hold']);
  });
  it.each(['{', ' '.repeat(2049)])('损坏或超长不允许重新登记', (bad) => {
    writeFileSync(file, bad, { mode: 0o600 });
    expect(() => readEvidenceHold(dir)).toThrow();
    expect(() => registerEvidenceHold(dir, record)).toThrow();
    expect(readFileSync(file, 'utf8')).toBe(bad);
  });
  it('缺少运行目录不是没有锁', () => { expect(() => readEvidenceHold(join(dir, 'absent'))).toThrow(); });
  it('拒绝符号链接、悬空链接、硬链接及不安全权限', () => {
    const other = join(dir, 'other');
    symlinkSync(other, file);
    expect(() => registerEvidenceHold(dir, record)).toThrow();
    expect(existsSync(other)).toBe(false);
    writeFileSync(other, JSON.stringify(record), { mode: 0o600 });
    expect(() => readEvidenceHold(dir)).toThrow();
    rmSync(file); linkSync(other, file);
    expect(() => readEvidenceHold(dir)).toThrow();
    rmSync(other); chmodSync(file, 0o644);
    expect(() => readEvidenceHold(dir)).toThrow();
  });
});
