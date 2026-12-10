import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach,beforeEach,describe,expect,it } from 'vitest';
import { checkLifecyclePlatform, lifecycle, windowsLifecycleTools } from './runtime.js';

describe('生命周期平台边界',()=>{
  it('区分已实现和未实现的平台，不执行 shell 或写文件',()=>{expect(()=>checkLifecyclePlatform('win32')).not.toThrow();expect(()=>checkLifecyclePlatform('aix')).toThrow();expect(()=>checkLifecyclePlatform('darwin')).not.toThrow();expect(()=>checkLifecyclePlatform('linux')).not.toThrow();});
});

describe.skipIf(!['darwin','linux','win32'].includes(process.platform))('离线专用前缀',()=>{
  let root:string,prefix:string,cache:string;
  beforeEach(()=>{root=realpathSync(mkdtempSync(join(tmpdir(),'testops-life-')));prefix=join(root,'prefix');cache=join(root,'cache');mkdirSync(prefix);mkdirSync(cache);mkdirSync(join(cache,'_cacache'));});
  afterEach(()=>rmSync(root,{recursive:true,force:true}));
  function release(version:string){
    const dir=join(root,version);mkdirSync(dir);mkdirSync(join(dir,'package'));mkdirSync(join(dir,'package','bin'));
    writeFileSync(join(dir,'package','package.json'),JSON.stringify({name:'ai-testops',version,bin:{testops:'bin/testops.js'},dependencies:{}}));
    writeFileSync(join(dir,'package','bin','testops.js'),'console.log('+JSON.stringify(version)+');');
    const artifact=join(dir,'release.tgz');const tar=process.platform==='win32'?windowsLifecycleTools(process.execPath,process.env.SystemRoot??'').tar:'tar';execFileSync(tar,['-czf',artifact,'package'],{cwd:dir});return {prefix,cache,artifact,apply:true,sha256:createHash('sha256').update(readFileSync(artifact)).digest('hex')};
  }
  it('A→B→A，篡改制品和修复、卸载保留用户文件',()=>{
    const a=release('1.0.0'),b=release('2.0.0'),control={prefix,apply:true};
    expect(lifecycle('install',{...a,apply:false}).action).toBe('planned');expect(readdirSync(prefix)).toEqual([]);
    const first=lifecycle('install',a);expect(execFileSync(process.execPath,[first.entry!],{encoding:'utf8'}).trim()).toBe('1.0.0');
    expect(lifecycle('install',a).action).toBe('unchanged');writeFileSync(join(prefix,'unrelated.txt'),'保留');
    expect(()=>lifecycle('update',{...b,sha256:'a'.repeat(64)})).toThrow(/SHA-256/);
    expect(lifecycle('update',b).active?.version).toBe('2.0.0');expect(lifecycle('rollback',control).active?.id).toBe(first.active?.id);
    writeFileSync(first.entry!,'// 用户编辑');expect(lifecycle('status',control).ok).toBe(false);
    const fixed=lifecycle('repair',a);expect(fixed.ok).toBe(true);expect(fixed.retained).toContain(first.active?.id);
    expect(lifecycle('uninstall',{prefix,apply:false}).action).toBe('planned');expect(lifecycle('status',control).active?.version).toBe('1.0.0');
    expect(lifecycle('uninstall',control).active).toBeNull();expect(readFileSync(first.entry!,'utf8')).toContain('用户编辑');expect(readFileSync(join(prefix,'unrelated.txt'),'utf8')).toBe('保留');
  },30000);
  it('拒绝占用或含逃逸链接的前缀',()=>{
    const a=release('1.0.0');writeFileSync(join(prefix,'unrelated'),'用户');expect(()=>lifecycle('install',a)).toThrow();
    rmSync(join(prefix,'unrelated'));symlinkSync(root,join(prefix,'.testops-runtime'),process.platform==='win32'?'junction':'dir');expect(()=>lifecycle('install',a)).toThrow();
  });
});
