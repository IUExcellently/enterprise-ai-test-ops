import { expect, it } from 'vitest';
import { loadValidEntries, mutate } from '../assets/__fixtures__/helpers.js';
import { traceAssets } from './index.js';
const entries = loadValidEntries().filter(x=>/^(requirements|acceptance-criteria|test-cases|history)\//.test(x.path));
const scan = (list=entries) => ({mode:'collection' as const, files:list.length, entries:list, issues:[]});
it('稳定输出版本映射且不泄露标题或入口',()=>{
  const r = traceAssets(scan());
  expect(traceAssets(scan([...entries].reverse()))).toEqual(r);
  expect(r.cases.length).toBe(3);
  expect(r.criteria[0]?.requirement).toMatch(/^req-.*@\d+$/);
  expect(JSON.stringify(r)).not.toMatch(/"entry":|"title":|"steps":|"approval":/);
});
it('缺用例和缺标准分开，不推断执行结果',()=>{
  const r=traceAssets(scan(entries.filter(x=>/^(requirements|acceptance-criteria)\//.test(x.path))));
  expect(r.criteria.every(x=>x.missingCase)).toBe(true);
  expect(traceAssets(scan(entries.filter(x=>x.path.startsWith('requirements/')))).requirements.every(x=>x.missingCriterion)).toBe(true);
});
it('拒绝无效引用、不完整范围和运行数据',()=>{
  expect(()=>traceAssets(scan(mutate(entries,'acceptance-criteria/ac-login-001.yaml',d=>{d.requirement={id:'req-login',version:999};})))).toThrow();
  expect(()=>traceAssets({...scan(),mode:'file'})).toThrow();
  expect(()=>traceAssets(scan(loadValidEntries()))).toThrow();
});
it('人工验证、草案及计划自动化互不替代',()=>{
  const input = mutate(entries,'acceptance-criteria/ac-login-002.yaml',d=>{d.verification='manual';});
  const r=traceAssets(scan(input));
  expect(r.criteria.find(x=>x.id==='ac-login-002')?.verification).toBe('manual');
  expect(r.cases.find(x=>x.id==='tc-login-002')).toMatchObject({review:'draft',automation:'none',entryDeclared:false});
  const planned=traceAssets(scan(mutate(input,'test-cases/tc-login-002.yaml',d=>{d.automation={status:'planned'};})));
  expect(planned.cases.find(x=>x.id==='tc-login-002')).toMatchObject({review:'draft',automation:'planned'});
});
