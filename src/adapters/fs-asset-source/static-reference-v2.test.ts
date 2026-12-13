import {expect,it} from 'vitest';
import {mkdtempSync,mkdirSync,realpathSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {canonicalJson} from '../../core/assets/index.js';
import {digestTableBytes} from '../../core/table-intake/review.js';
import {inspectStaticReferenceBundle} from './static-reference-bundle.js';
it('同一已审清单读取有界子目录资源，SVG 只核验字节，目录别名、穿越与漂移停止',()=>{
  const root=realpathSync(mkdtempSync(join(tmpdir(),'testops-ref-v2-')));
  try{
    mkdirSync(join(root,'assets'),{mode:0o700});symlinkSync('assets',join(root,'alias'));
    const contents=[['index.html','html','<main>示例</main>'],['assets/shape.svg','svg','<svg><text>静态示例</text></svg>'],['assets/theme.css','css','main{color:black}']];
    const files=contents.map(v=>{const [name,kind,raw]=v as [string,string,string];const bytes=Buffer.from(raw);writeFileSync(join(root,name),bytes,{mode:0o600});return {name,kind,size:bytes.length,digest:digestTableBytes(bytes)};});
    const read=(entries=files,format='local-static-reference/v2')=>{const bytes=Buffer.from(canonicalJson({format,files:entries,entry:'index.html',revision:'r2'}));return inspectStaticReferenceBundle(root,bytes,digestTableBytes(bytes));};
    expect(read()).toMatchObject({files,rawRenderingAuthorized:false,safeDraft:null});
    for(const name of ['alias/shape.svg','assets/../assets/shape.svg'])expect(()=>read([files[0]!,{...files[1]!,name}])).toThrow();
    expect(()=>read(files,'local-static-reference/v1')).toThrow();writeFileSync(join(root,'assets/theme.css'),'main{color:brown}');expect(()=>read()).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
});
