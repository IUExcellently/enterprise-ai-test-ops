import {createHash} from 'node:crypto';
import {linkSync,mkdtempSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach,expect,it} from 'vitest';
import {canonicalJson} from '../../core/assets/digest.js';
import {inspectStaticReferenceBundle} from './static-reference-bundle.js';

const roots:string[]=[];
afterEach(()=>{for(const p of roots.splice(0))rmSync(p,{recursive:true,force:true});});
const hash=(b:Buffer)=>'sha256:'+createHash('sha256').update(b).digest('hex');
function assets(html='<h2>标题</h2><button>保存</button>'){
  const root=realpathSync(mkdtempSync(join(tmpdir(),'testops-static-bundle-')));roots.push(root);
  const files=[['index.html','html',html],['theme.css','css','p { color: green }']].map(parts=>{
    const [name,kind,text]=parts as [string,string,string],bytes=Buffer.from(text);
    writeFileSync(join(root,name),bytes,{flag:'wx',mode:0o600});
    return {name,kind,size:bytes.length,digest:hash(bytes)};
  });
  const m={entry:'index.html',files,format:'local-static-reference/v1',revision:'r1'};
  const check=(v:unknown=m)=>{const bytes=Buffer.from(canonicalJson(v));return inspectStaticReferenceBundle(root,bytes,hash(bytes));};
  return {root,files,m,check};
}
it('逐文件校验合成 HTML/CSS；仅重编译有限无属性 HTML 片段，不还原或加载 CSS',()=>{
  const f=assets();const r=f.check();
  expect(r.files).toEqual(f.files);expect(r.safeDraft?.componentIds).toEqual(['ref-1','ref-2']);
  expect(r.safeDraft?.document.toString()).toContain('disabled');
  expect(r.safeDraft?.document.toString()).not.toContain('theme.css');expect(r.evidenceAuthorized).toBe(false);
});
it('超出片段语法的合法原件也只核验字节，不解释链接或启用渲染',()=>{
  const r=assets('<main><p class="text">标题</p></main>').check();
  expect(r.safeDraft).toBeNull();expect(r.rawRenderingAuthorized).toBe(false);
});
it('拒绝漂移的原件和清单、重复资源及未批准的相对路径',()=>{
  const f=assets();
  expect(()=>f.check({...f.m,files:[...f.files,f.files[0]]})).toThrow();
  expect(()=>f.check({...f.m,files:[{...f.files[0],name:'../index.html'}]})).toThrow();
  expect(()=>inspectStaticReferenceBundle(f.root,Buffer.from(canonicalJson(f.m)),'sha256:'+'0'.repeat(64))).toThrow();
  writeFileSync(join(f.root,'theme.css'),'p { color: brown }');expect(()=>f.check()).toThrow();
});
it('拒绝符号链接与多硬链接文件，不读取其他目录内容',()=>{
  const f=assets(),p=join(f.root,'theme.css');linkSync(p,join(f.root,'alias.css'));expect(()=>f.check()).toThrow();
  rmSync(join(f.root,'alias.css'));rmSync(p);symlinkSync('index.html',p);expect(()=>f.check()).toThrow();
});
