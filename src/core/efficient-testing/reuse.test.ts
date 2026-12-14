import {describe,expect,it} from 'vitest';
import {prepareAssetReuse} from './reuse.js';

const d=(n:number)=>'sha256:'+String(n).repeat(64);
const plan=(caseId:string)=>({version:1,caseId,sourceFiles:[{path:'src/a.vue',digest:d(1)}],
  steps:[{op:'fill',target:{by:'label',name:'名称'},value:'不应持久化'},
    {op:'expect-visible',target:{by:'label',name:'保存'},expected:true,source:'UED',ref:'UI1',digest:d(2)}]});
const input={version:1,projectDigest:d(3),graphDigest:d(4),runtimeDigest:d(5),adapterDigest:d(6),policyDigest:d(7),
  browser:'chromium',browserVersion:'158.0.8127.37',viewport:{width:1280,height:720,dpr:1},plans:[plan('a'),plan('b')]};
describe('设计资产复用',()=>{
  const prior=prepareAssetReuse(input);
  it('回读仅提供设计候选，不缓存正文或复用许可',()=>{
    expect(prior.impact.redesign).toEqual(['a','b']);
    expect(JSON.stringify(prior)).not.toContain('不应持久化');
    const next=prepareAssetReuse(input,JSON.parse(JSON.stringify(prior)));
    expect(next).toMatchObject({snapshotDigest:prior.snapshotDigest,impact:{reuseCandidates:['a','b']},
      executionAuthorized:false,evidenceAuthorized:false,maySkipRegression:false});
  });
  it('区分删除、独立引用变化和未改变的用例',()=>{
    const changed=plan('a');
    changed.steps[1]!.ref='UI2';
    expect(prepareAssetReuse({...input,plans:[changed,plan('b')]},prior).impact)
      .toMatchObject({reuseCandidates:['b'],redesign:['a']});
    expect(prepareAssetReuse({...input,plans:[changed]},prior).impact.removed).toEqual(['b']);
  });
  it('任何全局绑定变化均失效',()=>{
    for(const delta of [{viewport:{...input.viewport,dpr:2}},{browserVersion:'158.1'},
      ...['projectDigest','graphDigest','runtimeDigest','policyDigest','adapterDigest'].map(k=>({[k]:d(8)}))])
      expect(prepareAssetReuse({...input,...delta},prior).impact.redesign).toEqual(['a','b']);
  });
  it('不采信损坏历史、授权标记或冲突绑定',()=>{
    expect(()=>prepareAssetReuse(input,{...prior,snapshotDigest:d(1)})).toThrow();
    expect(()=>prepareAssetReuse(input,{...prior,executionAuthorized:true})).toThrow();
    const changed=plan('a');
    changed.sourceFiles[0]!.digest=d(9);
    for(const plans of [[changed,plan('b')],[changed,changed],Array.from({length:129},(_,i)=>plan(String(i)))])
      expect(()=>prepareAssetReuse({...input,plans})).toThrow();
  });
});
