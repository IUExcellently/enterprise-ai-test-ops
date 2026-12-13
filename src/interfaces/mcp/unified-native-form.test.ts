import {it,expect} from 'vitest';
import {createUnifiedTools} from './unified-explorer-tools.js';
const chrome=it.skipIf(process.platform!=='darwin'||process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
chrome.each([
  {target:'workorder-form',steps:['展开工单甲','勾选加急','说明：合成说明','取消加急','收起工单甲']},
  {target:'booking-form',steps:['展开会议预约','参与方式：到场','座位备注：合成备注','参与方式：远程','选中下午','席位数：2','收起会议预约']},
])('两个独立固定表单共享原生探索处理器：$target',async({target,steps})=>{
  const s=createUnifiedTools();
  const view=(f:Awaited<ReturnType<typeof s.call>>)=>{if(!('candidates' in f)||!f.observation||!('fields' in f.observation))throw Error('not-native');return {...f,fields:f.observation.fields};};
  try{
    let f=view(await s.call('observe_candidates',{target}));
    for(const label of steps){
      const choice=f.candidates.find(c=>c.label===label);
      expect(choice,label).toBeTruthy();
      await expect(s.call('choose_candidate',{candidateId:choice!.candidateId,value:'free'})).rejects.toThrow();
      f=view(await s.call('choose_candidate',{candidateId:choice!.candidateId}));
      await expect(s.call('choose_candidate',{candidateId:choice!.candidateId})).rejects.toThrow();
      if(label==='勾选加急'||label==='参与方式：到场')expect(f.fields).toContainEqual(expect.objectContaining({name:label==='勾选加急'?'说明':'座位备注',visible:true,required:true,missing:true}));
      if(label.includes('：合成'))expect(f.fields).toContainEqual(expect.objectContaining({kind:'textarea',valid:true,missing:false}));
      if(label==='参与方式：远程')expect(f.fields.some(x=>x.name==='座位备注')).toBe(false);
      expect(f.candidates.filter(c=>['日期','件数','资源'].includes(String(c.controlId)))).toEqual([]);
    }
    expect(f.networkRequests).toBe(0);
    const cp=await s.call('read_checkpoint',{});
    expect(cp.transitions).toEqual(expect.arrayContaining([expect.objectContaining({relation:'into-detail'}),expect.objectContaining({relation:'back-to-parent'})]));
    if(!('unexplored' in cp))throw Error('checkpoint-required');
    expect(cp.authorization).toBe('not-inherited');
    expect(cp.unexplored.length).toBeGreaterThan(0);
    expect(cp.unexplored.every(c=>c.action.length>0&&c.observationId.length>0&&c.controlId.length>0)).toBe(true);
    expect(JSON.stringify(cp)).not.toMatch(/candidateId|ticket/u);
  }finally{s.close();}
},30000);
chrome('排期字段按许可选择日期和多选，并核验焦点、必填及选中关系',async()=>{
  const s=createUnifiedTools();
  const frame=(f:Awaited<ReturnType<typeof s.call>>)=>{if(!('candidates' in f)||!f.observation||!('fields' in f.observation))throw Error('fields-required');return {...f,fields:f.observation.fields};};
  try{
    let f=frame(await s.call('observe_candidates',{target:'access-form'}));
    for(const [label,name,want] of [
      ['生效日期：2026-06-10','生效日期',{valid:true,formName:'合成排期',validationSource:'native-html'}],
      ['添加适用时段：上午','适用时段',{selectedOptions:['上午']}],['添加适用时段：下午','适用时段',{selectedOptions:['上午','下午']}],
      ['移除适用时段：上午','适用时段',{selectedOptions:['下午']}],['聚焦主题','主题',{focused:true}],['移出主题','主题',{focused:false}],
      ['主题：合成搜索','主题',{valid:true,placeholder:'合成主题'}],
    ] as const){
      const c=f.candidates.find(x=>x.label===label);expect(c).toBeDefined();
      f=frame(await s.call('choose_candidate',{candidateId:c!.candidateId}));
      expect(f.fields.find(x=>x.name===name)).toMatchObject(want);
    }
  }finally{s.close();}
},30000);
