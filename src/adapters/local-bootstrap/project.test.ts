import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, mkdirSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diagnose, initialize } from './project.js';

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
  it('不接管无标记的目录',()=>{mkdirSync(join(root,'.testops'));expect(()=>initialize(root,false)).toThrow();expect(readdirSync(join(root,'.testops'))).toEqual([]);});
  it('拒绝目标链接及子项链接，不向外写入',()=>{
    const dir=join(root,'other');mkdirSync(dir);const target=join(root,'.testops');symlinkSync(dir,target);
    expect(()=>initialize(root,false)).toThrow();expect(()=>initialize(target,false)).toThrow();expect(readdirSync(dir)).toEqual([]);
    rmSync(target);initialize(root,false);rmSync(join(target,'assets'),{recursive:true});symlinkSync(dir,join(target,'assets'));rmSync(join(target,'README.md'));
    expect(()=>initialize(root,false)).toThrow();expect(readdirSync(target)).not.toContain('README.md');
  });
  it('区分缺失和未核验，诊断无写入',()=>{const r=diagnose(root,'web');expect(r.ok).toBe(false);expect(r.checks.map(c=>c.status)).toEqual(['ready','missing','missing','unknown']);expect(readdirSync(root)).toEqual([]);});
});
