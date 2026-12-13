import {createHash} from 'node:crypto';
import {mkdtempSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {expect,it} from 'vitest';
import {canonicalJson} from '../../core/assets/digest.js';
import {runUiFidelityLab} from './ui-fidelity-lab.js';

const h=(s:string)=>'sha256:'+createHash('sha256').update(s).digest('hex');
it('CLI 仅返回摘要及数量；拒绝错误摘要或像素选项',async()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'testops-static-cli-')));
  try{
    const html='<p>不应出现在输出的标签内容</p>',file='index.html';
    const manifest=canonicalJson({format:'local-static-reference/v1',entry:file,revision:'r1',
      files:[{name:file,kind:'html',size:Buffer.byteLength(html),digest:h(html)}]});
    const path=join(root,'manifest.json');
    writeFileSync(join(root,file),html,{mode:0o600});writeFileSync(path,manifest,{mode:0o600});
    let out='';const io={stdout:(s:string)=>{out+=s;},stderr:()=>{}};
    const args=['static-bundle',root,path,'--digest',h(manifest)];
    expect(await runUiFidelityLab(args,io)).toBe(0);
    expect(JSON.parse(out)).toMatchObject({fileCount:1,componentCount:1,safeDraftCreated:true,evidenceAuthorized:false,fileDigests:[h(html)]});
    expect(out).not.toContain('标签内容');expect(out).not.toContain('index.html');out='';
    expect(await runUiFidelityLab([...args.slice(0,-1),h('unknown')],io)).not.toBe(0);
    expect(await runUiFidelityLab([...args,'--pixels'],io)).not.toBe(0);expect(out).toBe('');
  }finally{rmSync(root,{recursive:true,force:true});}
});
