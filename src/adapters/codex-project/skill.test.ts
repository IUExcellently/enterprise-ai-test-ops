import { directoryLink } from '../../../scripts/lib/test-link-fixtures.js';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach,beforeEach,describe,it,expect } from 'vitest';
import { codexSkill } from './skill.js';

describe('Codex 项目 Skill',()=>{
  let root:string;
  beforeEach(()=>{root=realpathSync(mkdtempSync(join(tmpdir(),'codex-skill-')));});
  afterEach(()=>rmSync(root,{recursive:true,force:true}));
  it('预演和状态不写，安装后逐字节一致且重复无改动',()=>{
    expect(codexSkill(root,'status',false).state).toBe('missing');
    expect(codexSkill(root,'install',true).state).toBe('planned');expect(readdirSync(root)).toEqual([]);
    const r=codexSkill(root,'install',false);expect(r.state).toBe('installed');
    expect(readFileSync(join(root,r.path))).toEqual(readFileSync(new URL('../../../skills/testops-web-sit/SKILL.md',import.meta.url)));
    expect(codexSkill(root,'install',false).state).toBe('present');expect(codexSkill(root,'status',false).runtimeDiscovery).toBe('unverified');
  });
  it('拒绝链接、不接管第三方文件、不覆盖用户内容',()=>{
    const dir=join(root,'other');mkdirSync(dir);directoryLink(dir,join(root,'.agents'));expect(()=>codexSkill(root,'install',false)).toThrow();
    expect(readdirSync(dir)).toEqual([]);rmSync(join(root,'.agents'));
    const file=join(root,codexSkill(root,'install',false).path);writeFileSync(file,'用户内容');
    expect(()=>codexSkill(root,'install',false)).toThrow();expect(readFileSync(file,'utf8')).toBe('用户内容');
  });
});

import { folders,projectSkill,type SkillTool } from './skill.js';

describe.each(Object.keys(folders) as SkillTool[])('%s 隔离项目安装与卸载',tool=>{
  let root:string;
  beforeEach(()=>{root=realpathSync(mkdtempSync(join(tmpdir(),'adapter-')));});
  afterEach(()=>rmSync(root,{recursive:true,force:true}));
  it('探索 Skill 与原 Skill 分开管理，不把安装当成宿主发现',()=>{
    const explorer='testops-project-explorer';
    const call=(mode:'install'|'status'|'uninstall',dry=false,apply=false)=>projectSkill(tool,root,mode,dry,apply,explorer);
    expect(call('install',true).state).toBe('planned');expect(readdirSync(root)).toEqual([]);
    const legacy=projectSkill(tool,root,'install',false);
    const added=call('install');expect(added.path).toBe(folders[tool]+'/skills/'+explorer+'/SKILL.md');
    expect(readFileSync(join(root,added.path))).toEqual(readFileSync(new URL('../../../skills/testops-project-explorer/SKILL.md',import.meta.url)));
    expect(call('status').runtimeDiscovery).toBe('unverified');expect(call('install').state).toBe('present');
    expect(call('uninstall',false,true).state).toBe('removed');expect(projectSkill(tool,root,'status',false).state).toBe('present');
    expect(legacy.path).not.toBe(added.path);call('install');writeFileSync(join(root,added.path),'用户维护');
    expect(()=>call('uninstall',false,true)).toThrow();expect(readFileSync(join(root,added.path),'utf8')).toBe('用户维护');
  });
  it('只使用对应项目目录，预览不写，明确执行才卸载，不移除共享目录',()=>{
    expect(projectSkill(tool,root,'install',true).state).toBe('planned');
    expect(readdirSync(root)).toEqual([]);
    const r=projectSkill(tool,root,'install',false);
    expect(r.path).toBe(folders[tool]+'/skills/testops-web-sit/SKILL.md');
    expect(projectSkill(tool,root,'uninstall',false).state).toBe('removal-planned');
    expect(projectSkill(tool,root,'status',false).state).toBe('present');
    expect(projectSkill(tool,root,'uninstall',false,true).state).toBe('removed');
    expect(readdirSync(join(root,folders[tool],'skills'))).toEqual([]);
  });
  it('不接管或移除相同的非受管文件，不移除改动的受管文件',()=>{
    const dest=join(root,folders[tool],'skills','testops-web-sit');
    const source=readFileSync(new URL('../../../skills/testops-web-sit/SKILL.md',import.meta.url));
    mkdirSync(dest,{recursive:true});writeFileSync(join(dest,'SKILL.md'),source);
    expect(projectSkill(tool,root,'install',false).state).toBe('present');
    expect(()=>projectSkill(tool,root,'uninstall',false,true)).toThrow();
    rmSync(dest,{recursive:true});projectSkill(tool,root,'install',false);
    writeFileSync(join(dest,'SKILL.md'),'用户已修改');
    expect(()=>projectSkill(tool,root,'uninstall',false,true)).toThrow();
    expect(readFileSync(join(dest,'SKILL.md'),'utf8')).toBe('用户已修改');
  });
});

import { createHash } from 'node:crypto';
describe('带内容摘要的安装收据',()=>{
  let root:string;
  const relative='.agents/skills/testops-web-sit/SKILL.md';
  const current=readFileSync(new URL('../../../skills/testops-web-sit/SKILL.md',import.meta.url));
  const old=Buffer.from('前一版本的合成 Skill');
  const sha=(b:Buffer)=>createHash('sha256').update(b).digest('hex');
  const receipt=(...b:Buffer[])=>'enterprise-ai-test-ops:v2:'+relative+'\n'+b.map(sha).join('\n')+'\n';
  const path=()=>join(root,'.agents/skills/testops-web-sit');
  const seed=(bytes:Buffer,stamp:string,name='.testops-managed-v2')=>{
    mkdirSync(path(),{recursive:true});writeFileSync(join(path(),'SKILL.md'),bytes);writeFileSync(join(path(),name),stamp);
  };
  beforeEach(()=>{root=realpathSync(mkdtempSync(join(tmpdir(),'skill-ver-')));});
  afterEach(()=>rmSync(root,{recursive:true,force:true}));
  it('按旧版摘要预演、实际升级，或直接卸载内容完好的旧版本',()=>{
    seed(old,receipt(old));
    expect(projectSkill('codex',root,'status',false).state).toBe('outdated');
    expect(projectSkill('codex',root,'install',true).state).toBe('upgrade-planned');
    expect(readFileSync(join(path(),'SKILL.md'))).toEqual(old);
    expect(projectSkill('codex',root,'install',false).state).toBe('upgraded');
    expect(readFileSync(join(path(),'SKILL.md'))).toEqual(current);
    expect(readFileSync(join(path(),'.testops-managed-v2'),'utf8')).toBe(receipt(current));
    projectSkill('codex',root,'uninstall',false,true);seed(old,receipt(old));
    expect(projectSkill('codex',root,'uninstall',false,true).state).toBe('removed');
  });
  it('双摘要写入后无论中断在替换前后，重试都收敛为单摘要',()=>{
    for(const bytes of [old,current]){
      seed(bytes,receipt(old,current));
      projectSkill('codex',root,'install',false);
      expect(readFileSync(join(path(),'.testops-managed-v2'),'utf8')).toBe(receipt(current));
      projectSkill('codex',root,'uninstall',false,true);
    }
  });
  it('旧版无摘要收据仅在与当前发行内容严格一致时迁移，否则拒绝',()=>{
    const v1='enterprise-ai-test-ops:v1:'+relative+'\n';
    seed(old,v1,'.testops-managed-v1');
    expect(()=>projectSkill('codex',root,'install',false)).toThrow();
    expect(()=>projectSkill('codex',root,'uninstall',false,true)).toThrow();
    expect(readFileSync(join(path(),'SKILL.md'))).toEqual(old);
    writeFileSync(join(path(),'SKILL.md'),current);
    expect(projectSkill('codex',root,'install',false).state).toBe('migrated');
    expect(readdirSync(path()).sort()).toEqual(['.testops-managed-v2','SKILL.md']);
  });
});
