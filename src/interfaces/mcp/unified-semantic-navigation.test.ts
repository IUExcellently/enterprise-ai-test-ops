import {expect,it} from 'vitest';
import {createUnifiedTools} from './unified-explorer-tools.js';
const chrome=it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
chrome.each([
  ['semantic-menu','运营中心','知识目录','资料详情','历史记录'],
  ['semantic-tree','教学资源','课程分类','课程抽屉','修订记录'],
])('%s 在离线 Chrome 下逐层展开、切换页签并返回',async(target,a,b,c,d)=>{
  const s=createUnifiedTools();
  try{
    let f=await s.call('observe_candidates',{target});
    for(const label of [a,b,c,d,c,b,a]){
      if(!('candidates' in f))throw Error('missing-frame');
      expect(f.candidates.some(x=>x.label==='提交并发布')).toBe(false);
      const item=f.candidates.find(x=>x.label===label);
      expect(item).toBeDefined();
      f=await s.call('choose_candidate',{candidateId:item!.candidateId});
      await expect(s.call('choose_candidate',{candidateId:item!.candidateId})).rejects.toThrow();
    }
    const cp=await s.call('read_checkpoint',{});
    if(!('states' in cp))throw Error('missing-history');
    expect(cp.uniqueStateCount).toBeLessThan(cp.states.length);
    expect(cp.states[0]?.stateId).toBe(cp.states.at(-1)?.stateId);
    expect(cp.transitions.map(x=>x.action)).toEqual(['expand-menu','expand-menu','open-detail','switch-tab','close-detail','collapse-menu','collapse-menu']);
    expect(JSON.stringify(cp)).not.toContain('candidateId');
  }finally{s.close();}
},30000);
