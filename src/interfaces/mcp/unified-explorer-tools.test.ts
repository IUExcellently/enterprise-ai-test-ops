import {expect,it} from 'vitest';
import {createUnifiedTools} from './unified-explorer-tools.js';
function view(f:Awaited<ReturnType<ReturnType<typeof createUnifiedTools>['call']>>){if(!('candidates' in f))throw Error('unexpected-checkpoint');return f;}
const chrome=it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
chrome('固定工单：列表下钻与返回、加急联动与只读限制均来自真实页面',async()=>{
  const session=createUnifiedTools();
  try{
    let frame=view(await session.call('observe_candidates',{target:'workorder'}));
    expect(frame.stateId).toBe('list');
    const states=[frame.stateId];
    for(const label of ['查看工单甲','标记加急','取消加急','返回列表']){
      const choice=frame.candidates.find(c=>c.label===label)!;
      frame=view(await session.call('choose_candidate',{candidateId:choice.candidateId}));
      states.push(frame.stateId);
      if(label==='标记加急')expect(frame.observation).toMatchObject({breadcrumb:'列表 / 工单甲',noteVisible:true,noteRequired:true,maxLength:'24',min:'1',max:'8',readOnly:true,dateDisabled:true});
    }
    expect(states).toEqual(['list','detail','detail-expedited','detail','list']);
    expect(frame).toMatchObject({remaining:0,candidates:[],networkRequests:0});
    expect(frame.transitions).toHaveLength(4);
    const checkpoint=await session.call('read_checkpoint',{});expect(checkpoint).toMatchObject({authorization:'not-inherited',transitions:frame.transitions});expect(JSON.stringify(checkpoint)).not.toMatch(/candidateId|ticket/u);
  }finally{session.close();}
},30000);
chrome.each(['delivery','course','personnel'])('同一工具名与同一种有限票据：%s',async target=>{
  const s=createUnifiedTools();
  try{
    const f=view(await s.call('observe_candidates',{target}));
    const id=f.candidates[0]!.candidateId;
    const after=view(await s.call('choose_candidate',{candidateId:id}));
    expect(after.generation).toBe(1);
    await expect(s.call('choose_candidate',{candidateId:id})).rejects.toThrow('stale');
    await expect(s.call('observe_candidates',{target:'workorder'})).rejects.toThrow('target-mismatch');
  }finally{s.close();}
},30000);
