import { expect,it } from 'vitest';
import { readFileSync } from 'node:fs';
import { makeBundle } from '../../core/review-bundle/index.js';
const example=(kind:string)=>readFileSync(new URL('../../../openspec/changes/add-ai-case-generation-and-traceability/'+kind+'-example.json',import.meta.url));
const request=(values:Record<string,unknown>={})=>Buffer.from(JSON.stringify({...(JSON.parse(example('review').toString()) as Record<string,unknown>),...values}));
const outline=example('outline'),plan=example('plan');
it('审核材料可重复并且原始字节、目标、可选脚本都纳入绑定',()=>{
 const a=makeBundle(request(),outline,plan);
 expect(a).toEqual(makeBundle(request(),outline,plan)); expect(a.approval).toBe('not-granted');
 expect(makeBundle(request(),Buffer.concat([outline,Buffer.from('\n')]),plan).sha256).not.toBe(a.sha256);
 expect(makeBundle(request({target:'http://127.0.0.1:4210/profile'}),outline,plan).sha256).not.toBe(a.sha256);
 const script=Buffer.from('// 仅供人工检查的内容');
 const b=makeBundle(request({includeScript:true}),outline,plan,script);
 const source=Buffer.from('合成需求，不输出正文');
 const c=makeBundle(request({includeRequirements:true}),outline,plan,undefined,source);
 expect(c.files.some(f=>f.name==='requirements.md')).toBe(true);
 expect(c.sha256).not.toBe(a.sha256); expect(JSON.stringify(c)).not.toContain('不输出正文');
 expect(b.sha256).not.toBe(a.sha256); expect(JSON.stringify(b)).not.toContain('仅供人工检查');
});
it('目标、用例、声明操作、文件与限额不能超出可复核范围',()=>{
 for(const fields of [{target:'https://example.invalid/'},{caseId:'tc-other'},{operations:['click']},{includeScript:true},{includeRequirements:true},{unknown:true}]){
   expect(()=>makeBundle(request(fields),outline,plan)).toThrow();
 }
 expect(()=>makeBundle(request({includeScript:true}),outline,plan,Buffer.alloc(65537))).toThrow();
});
it('仅脚本审核不需要伪造计划，声明操作不是已验证权限',()=>{
 const r=request({mode:'script-only',includeScript:true}),script=Buffer.from('// 合成占位');
 const b=makeBundle(r,outline,undefined,script);
 expect(b).toMatchObject({operationsBasis:'unverified-human-review-required',approval:'not-granted'});
 expect(b.files.some(f=>f.name==='plan.json')).toBe(false);
 expect(()=>makeBundle(r,outline,plan,script)).toThrow();
 expect(()=>makeBundle(r,outline,undefined)).toThrow();
});

it('仅 API 草案可声明 HTTP 操作，声明不产生许可',()=>{
 const ops=['http-get','http-post','http-delete'];
 const script=Buffer.from('// 仅作为待复核输入');
 const r=request({mode:'script-only',includeScript:true,operations:ops});
 expect(makeBundle(r,outline,undefined,script)).toMatchObject({
   operations:['http-delete','http-get','http-post'],
   operationsBasis:'unverified-human-review-required',
   execution:'not-performed',
 });
 expect(()=>makeBundle(request({operations:ops}),outline,plan)).toThrow();
});
