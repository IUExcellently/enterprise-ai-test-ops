import { expect, it } from 'vitest';
import { join } from 'node:path';
import { VALID_DIR } from '../../core/assets/__fixtures__/helpers.js';
import { runTrace } from './trace.js';
const invoke = (args:string[])=>{
  let out='',err='';
  const code=runTrace(args,{name:'testops',version:'test'},{stdout:s=>{out+=s;},stderr:s=>{err+=s;}});
  return {code,out,err};
};
it('有效集合可输出机器报告，缺口不等于命令失败',()=>{
  const r=invoke([join(VALID_DIR,'requirements'),'--json']);
  expect(r.code).toBe(0);
  expect(JSON.parse(r.out)).toMatchObject({reportVersion:1,cases:[],criteria:[]});
  expect(invoke([join(VALID_DIR,'requirements')]).out).toContain('缺验收标准');
});
it('拒绝单个文件、非法参数和运行目录',()=>{
  expect(invoke(['--help']).code).toBe(0);
  expect(invoke(['--nope']).code).toBe(2);
  expect(invoke([join(VALID_DIR,'requirements/req-login.yaml')]).code).toBe(1);
  expect(JSON.parse(invoke([VALID_DIR,'--json']).out)).toEqual({reportVersion:1,error:'invalid-asset-scope'});
});
