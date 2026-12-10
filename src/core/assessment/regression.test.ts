import { expect,it } from 'vitest';
import type { ExecutionStep } from '../assets/index.js';
import { compareFailedAssertions,compareRegression } from './regression.js';

const step = (passed:boolean, expected='须退还一件'):ExecutionStep=>({
  id:'s1',title:'查看状态',status:passed?'Passed':'Failed',
  assertions:[{id:'a1',description:'状态一致',expected,actual:'不公开响应',passed}],
});
it('只关联同标识、描述和期望的已观察失败，不披露断言原文',()=>{
  expect(compareFailedAssertions([step(false)],[step(true)])).toEqual([{step:'s1',assertion:'a1',afterPassed:true}]);
  expect(compareFailedAssertions([step(false)],[step(false)])[0]?.afterPassed).toBe(false);
  for(const after of [[],[step(true,'改写期望')],[{...step(true),id:'s2'}],[step(true),step(true)]])
    expect(compareFailedAssertions([step(false)],after)[0]?.afterPassed).toBeNull();
  expect(compareFailedAssertions([step(true)],[step(true)])).toEqual([]);
});
it('没有可核验的运行时不生成恢复结果',()=>{
  const scan={mode:'collection' as const,entries:[],files:0,issues:[]};
  expect(compareRegression(scan,scan,'tc-none','node')).toMatchObject({outcome:'inconclusive'});
});
