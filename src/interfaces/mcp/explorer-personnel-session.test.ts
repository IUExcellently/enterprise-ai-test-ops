import type {PersonnelFrame} from '../../adapters/playwright/synthetic-personnel-session.js';
import {expect,it} from 'vitest';
import {createPersonnelSession} from './explorer-personnel-session.js';

it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1')('独立禁网 Chrome：当前候选可分支、过期和越权请求拒绝、预算不可重放',async()=>{
  const session=createPersonnelSession();
  try{
    const first=await session.call('observe_personnel',{});
    expect(first.results).toEqual(['合成甲','合成乙','合成丙']);
    expect(first.candidates.map(c=>c.label)).toEqual(['合成甲','无匹配']);
    const ticket=first.candidates[1]!.ticket;
    await expect(session.call('choose_personnel_candidate',{...ticket,value:'自由输入'})).rejects.toThrow('invalid-arguments');
    await expect(session.call('choose_personnel_candidate',{...ticket,sessionId:'foreign'})).rejects.toThrow('stale-observation');
    const choose=(frame:PersonnelFrame,label:string)=>session.call('choose_personnel_candidate',frame.candidates.find(c=>c.label===label)!.ticket);
    const none=await choose(first,'无匹配');expect(none.results).toEqual([]);
    await expect(session.call('choose_personnel_candidate',ticket)).rejects.toThrow('stale-observation');
    const all=await choose(none,'清空查询');expect(all.results).toEqual(first.results);
    const single=await choose(all,'合成甲');expect(single.results).toEqual(['合成甲']);
    const final=await choose(single,'清空查询');expect(final.results).toEqual(first.results);
    expect(final).toMatchObject({remaining:0,networkRequests:0,candidates:[],viewport:{width:1280,height:720,dpr:1},formal:false});
    expect(final.transitions).toHaveLength(4);
    await expect(session.call('choose_personnel_candidate',ticket)).rejects.toThrow('budget-exhausted');
  }finally{session.close();}
},30000);
