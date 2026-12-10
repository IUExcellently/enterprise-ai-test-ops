import { directoryLink, fileLink } from '../../../scripts/lib/test-link-fixtures.js';
import { afterEach, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { prepareDraft, MAX_OUTLINE_BYTES } from '../../core/drafting/index.js';
import { runDraft } from './draft.js';
import { traceAssets } from '../../core/traceability/index.js';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
const enc=(v:unknown)=>Buffer.from(JSON.stringify(v));
const when='2026-01-01T00:00:00Z';
const data={outlineVersion:1,sourceId:'DOC-7',requirements:[{key:'profile',title:'Profile'}],criteria:[{key:'width',title:'Width',requirement:'profile',statement:'Layout stays usable',verification:'manual'}],cases:[{key:'explore',title:'Explore',covers:[],testType:'manual',automation:'none',steps:[{key:'check',action:'View layout',expected:'No overlap'}]}]};
const dirs:string[]=[];
afterEach(()=>{for(const d of dirs.splice(0))rmSync(d,{recursive:true,force:true});});
const project=()=>{const d=mkdtempSync(join(realpathSync(tmpdir()),'testops-draft-test-'));dirs.push(d);const input=join(d,'outline.json'),dst=join(d,'assets');writeFileSync(input,enc(data));return {d,input,dst};};
const cli=(args:string[])=>{let output='';const code=runDraft(args,{version:'test',name:'testops'},{stdout:s=>{output+=s;},stderr:s=>{output+=s;}});return {code,output};};
it('稳定 ID、草案来源、未映射与缺口',()=>{
  const p=prepareDraft(enc(data),when);
  expect(p.summary).toEqual({requirements:1,criteria:1,cases:1,missingCriterion:0,missingCase:1,manualCriteria:1,unmappedCases:1});
  expect(p.entries.every(e=>(JSON.parse(Buffer.from(e.bytes).toString()) as {review:{status:string}}).review.status==='draft')).toBe(true);
  expect(p.entries.map(e=>e.path)).toContain('requirements/req-profile.json');
});
it('拒绝无效关系、重复键、敏感来源、非法入口和超限文件',()=>{
  const req=data.requirements[0]!;
  for(const bytes of [enc({...data,review:{status:'approved'}}),enc({...data,sourceId:'/private/doc'}),enc({...data,requirements:[req,req]}),enc({...data,criteria:[{...data.criteria[0],requirement:'missing'}]}),enc({...data,cases:[{...data.cases[0],entry:'../script'}]}),Buffer.from('{"outlineVersion":1,"outlineVersion":2}'),Buffer.alloc(MAX_OUTLINE_BYTES+1)])
    expect(()=>prepareDraft(bytes,when)).toThrow();
});
it('预演、实际发布、拒绝覆盖、再扫描',()=>{
  const {input,dst}=project();
  const args=[input,'--out',dst,'--json'];
  expect(cli([...args,'--dry-run']).code).toBe(0);
  expect(existsSync(dst)).toBe(false);
  expect(cli(args).code).toBe(0);
  expect(traceAssets(scanAssetPath(dst)).cases[0]?.review).toBe('draft');
  const f=join(dst,'requirements','req-profile.json');const before=readFileSync(f);
  expect(cli(args).code).toBe(1);expect(readFileSync(f)).toEqual(before);
});
it('拒绝文件符号链接输入及悬空输出',ctx=>{
  const {d,input,dst}=project();const alias=join(d,'link');fileLink(ctx,input,alias);
  expect(cli([alias,'--out',dst]).code).toBe(1);
  fileLink(ctx,join(d,'absent'),dst);expect(cli([input,'--out',dst]).code).toBe(1);
});
it('拒绝链接父目录，非法输入不产生目标',()=>{
  const {d,input}=project();const aliasDir=join(d,'via');directoryLink(d,aliasDir);expect(cli([input,'--out',join(aliasDir,'new')]).code).toBe(1);
  writeFileSync(input,'{"sensitive":"not-for-output"}');const r=cli([input,'--out',join(d,'new'),'--json']);expect(r.code).toBe(1);expect(r.output).not.toContain('sensitive');expect(existsSync(join(d,'new'))).toBe(false);
});
