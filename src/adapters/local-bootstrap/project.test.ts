import { directoryLink } from '../../../scripts/lib/test-link-fixtures.js';
import type * as FsModule from 'node:fs';
import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, renameSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { diagnose, initialize } from './project.js';

vi.mock('node:fs', async (importOriginal) => {
  const fs = await importOriginal<typeof FsModule>();
  return { ...fs, writeFileSync: vi.fn(fs.writeFileSync), renameSync: vi.fn(fs.renameSync) };
});

describe('独立项目初始化与诊断',()=>{
  let root:string;
  beforeEach(()=>{root=realpathSync(mkdtempSync(join(tmpdir(),'bootstrap-')));});
  afterEach(()=>rmSync(root,{recursive:true,force:true}));
  it('预演不写；重入不变；已有测试数据保留',()=>{
    expect(initialize(root,true).changes.length).toBe(5);expect(readdirSync(root)).toEqual([]);
    initialize(root,false);
    const file=join(root,'.testops/assets/user.yaml');writeFileSync(file,'业务');
    expect(initialize(root,false).changes).toEqual([]);expect(readFileSync(file,'utf8')).toBe('业务');
    expect(diagnose(root,'core').ok).toBe(true);
  });
  it('首次准备标记写入失败：不留下空测试区，直接重试成功', () => {
    vi.mocked(writeFileSync).mockImplementationOnce(() => { throw Error('模拟磁盘写入失败'); });
    expect(() => initialize(root, false)).toThrow('模拟磁盘写入失败');
    expect(readdirSync(root)).toEqual([]);
    expect(initialize(root, false).ok).toBe(true);
    expect(diagnose(root, 'core').ok).toBe(true);
  });
  it.skipIf(process.platform === 'win32')('提交失败只撤回本次空预留，不删除意外写入的内容', () => {
    vi.mocked(renameSync).mockImplementationOnce(() => { throw Error('模拟提交失败'); });
    expect(() => initialize(root, false)).toThrow('模拟提交失败');
    expect(readdirSync(root)).toEqual([]);
    vi.mocked(renameSync).mockImplementationOnce(() => {
      writeFileSync(join(root, '.testops', 'user.txt'), '用户数据', { flag: 'wx' });
      throw Error('模拟提交失败');
    });
    expect(() => initialize(root, false)).toThrow('模拟提交失败');
    expect(readFileSync(join(root, '.testops', 'user.txt'), 'utf8')).toBe('用户数据');
    expect(() => initialize(root, false)).toThrow('不会覆盖');
  });
  it('不接管无标记的目录',()=>{mkdirSync(join(root,'.testops'));expect(()=>initialize(root,false)).toThrow();expect(readdirSync(join(root,'.testops'))).toEqual([]);});
  it('拒绝目标链接及子项链接，不向外写入',()=>{
    const dir=join(root,'other');mkdirSync(dir);const target=join(root,'.testops');directoryLink(dir,target);
    expect(()=>initialize(root,false)).toThrow();expect(()=>initialize(target,false)).toThrow();expect(readdirSync(dir)).toEqual([]);
    rmSync(target);initialize(root,false);rmSync(join(target,'assets'),{recursive:true});directoryLink(dir,join(target,'assets'));rmSync(join(target,'README.md'));
    expect(()=>initialize(root,false)).toThrow();expect(readdirSync(target)).not.toContain('README.md');
  });
  it('区分缺失和未核验，诊断无写入',()=>{const r=diagnose(root,'web');expect(r.ok).toBe(false);expect(r.checks.map(c=>c.status)).toEqual(['ready','missing','missing','unknown']);expect(readdirSync(root)).toEqual([]);});
});
