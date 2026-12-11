import {it,expect} from 'vitest';
import {collectPageGraph,validatePageGraph} from './index.js';
import type {ExplorationPlan,PageObserver} from './index.js';
const p:ExplorationPlan={version:1,entry:'https://example.invalid/',readOnlyPaths:['/','/a','/b'],testIds:[],maxDepth:1,maxPages:2,maxRequests:2,timeoutMs:5000};
const yes=()=>Promise.resolve(true);
const obs:PageObserver=(url)=>Promise.resolve({path:new URL(url).pathname,controls:[],links:['/a','/b'],viewport:{width:640,height:480},state:'observed'});
it('按预算截断且不当作全量覆盖，离线验图拒绝超范围和多余字段',async()=>{
  const g=await collectPageGraph(p,yes,obs);
  expect(g.pages.map(x=>x.path)).toEqual(['/','/a']);expect(g.unvisitedAllowed).toEqual(['/b']);
  await expect(validatePageGraph(p,g)).resolves.toEqual(g);
  await expect(validatePageGraph(p,{...g,edges:[]})).rejects.toThrow();
  await expect(validatePageGraph(p,{...g,rawContent:'outside-scope'})).rejects.toThrow();
  await expect(validatePageGraph({...p,maxDepth:0},g)).rejects.toThrow();
});
it('撤销授权、超时或未知路径的观察回执均不产生观察或通过事实',async()=>{
  const disallowed:PageObserver=async(u,l)=>({...await obs(u,l),links:['/not-approved']});
  expect((await collectPageGraph(p,yes,disallowed)).pages).toEqual([]);
  const aborted=await collectPageGraph({...p,timeoutMs:25},()=>new Promise(()=>{}),obs);
  expect(aborted.requests).toBe(0);expect(aborted.unknowns).toContain('时间预算已耗尽');
});
