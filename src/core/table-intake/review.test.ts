import { expect,it } from 'vitest';
import type { ExecutionRecord } from '../assets/index.js';
import { prepareTableCases,readCsv } from './index.js';
import { parseIntakeManifest, requiredTableAssertions, tableCoverage, validateTableCase } from './review.js';

const at='2026-12-11T00:00:00Z',actor={type:'program' as const,id:'testops-test'};
const keys=['table-step-1-line-1','table-step-2-line-2'];
function record(descriptions:string[],failed:string[]=[]):ExecutionRecord{
  return {schemaVersion:1,kind:'ExecutionRecord',id:'exe-synthetic',run:{id:'run-synthetic'},testCase:{id:'tc-demo',version:1,digest:'sha256:'+'0'.repeat(64)},configuration:'desktop',status:'Passed',
    executedBy:actor,recordedAt:at,attempts:[{number:1,status:'Passed',startedAt:at,finishedAt:at,steps:[{id:'test',title:'合成',
      status:'Passed',assertions:descriptions.map((description,i)=>({id:'a'+(i+1),description,expected:'原期望',actual:'合成观测',passed:!failed.includes(description)}))}]}]};
}
it('无关或重复的实际断言不能充当已审核预期',()=>{
  expect(tableCoverage(keys,record(keys))).toMatchObject({passed:2,missing:0,failed:0});
  expect(tableCoverage(keys,record([keys[0]!,'其他通过','table-step-2-line-3']))).toMatchObject({passed:1,missing:1,foreign:1});
  expect(tableCoverage(keys,record([keys[0]!,keys[0]!,keys[1]!]))).toMatchObject({passed:1,duplicate:1});
  expect(tableCoverage(keys,record(keys,[keys[1]!]))).toMatchObject({passed:1,failed:1});
  expect(tableCoverage(keys,undefined)).toMatchObject({passed:0,missing:2});
});
it('只绑定范围内的源预期，任何改写原预期或扩大范围都拒绝',()=>{
  const source=Buffer.from('标题,步骤,预期\n目录,"打开\n选中\n发送","可见\n名称\n已发送"\n');
  const mapping=Buffer.from(JSON.stringify({version:1,sourceId:'test',sheet:'CSV',headerRow:1,
    columns:{title:'标题',steps:'步骤',expected:'预期'},scope:{description:'只选择',stopCondition:'名称',excludedActions:['发送'],rows:[
      {row:2,throughStep:2,expectedByStep:[{step:1,line:1},{step:2,line:2}]}]}}));
  const draft=prepareTableCases(source,mapping,[readCsv(source)],at);
  const m=parseIntakeManifest(draft.entries.at(-1)!.bytes);
  const raw=Buffer.from(draft.entries[0]!.bytes).toString('utf8');
  const c=JSON.parse(raw) as Parameters<typeof validateTableCase>[0];
  expect(requiredTableAssertions(m.cases[0]!)).toEqual(keys);
  expect(validateTableCase(c,m.cases[0]!)).toEqual(keys);
  const second=c.steps[1];
  if(!second)throw Error('缺少第二条合成步骤');
  expect(()=>validateTableCase({...c,steps:[c.steps[0],{...second,expected:'被修改'}]},m.cases[0]!)).toThrow();
  expect(()=>validateTableCase({...c,steps:[...c.steps,{id:'step-3',action:'发送'}]},m.cases[0]!)).toThrow();
});
