import {expect,it} from 'vitest';
import {exploreSyntheticForm,isSyntheticFormId,runSyntheticFormLab} from './synthetic-form-explorer.js';

const chrome=it.skipIf(process.env.TESTOPS_PROJECT_PAGE_PROBE!=='1');
it('不接受 URL 或未知夹具，即使调用者直接调用适配器',async()=>{
  const url='https://other.invalid/';
  expect(isSyntheticFormId(url)).toBe(false);
  // @ts-expect-error 该负向示例故意传入未批准目标。
  await expect(runSyntheticFormLab(url)).rejects.toThrow('synthetic-form-not-approved');
});
chrome.each(['delivery-method','training-format'] as const)('真实 Chrome 原生字段联动：%s',async id=>{
  const r=await runSyntheticFormLab(id);
  expect(r).toMatchObject({stop:'complete',formal:false,requests:1,deniedRequests:0,executionAuthorization:'not-granted',executedTests:0,passed:0});
  expect(r.snapshots.map(s=>s.selection)).toEqual(['option-empty','option-one','option-two','option-empty']);
  expect(r.snapshots.map(s=>s.fields.filter(f=>f.visible).map(f=>f.id))).toEqual([
    ['choice'],['choice','first'],['choice','second'],['choice'],
  ]);
  expect(r.snapshots.map(s=>s.fields.map(f=>f.missing))).toEqual([
    [true,null,null],[false,true,null],[false,null,true],[true,null,null],
  ]);
  expect(r.graph?.checkpoint.states).toHaveLength(3);
  expect(r.graph?.checkpoint.edges).toHaveLength(3);
  expect(r.graph?.checkpoint.edges.every(e=>e.action==='choose-option-choice')).toBe(true);
  expect(r.graph?.checkpoint.currentStateId).toEqual(r.graph?.checkpoint.states[0]?.stateId);
  expect(JSON.stringify(r)).not.toMatch(/selectedIndex|validationMessage|配送方式|门店送达|培训方式/u);
},25000);
chrome('选择建议拒绝任意控件、原始值、旧观测和跨会话绑定',async()=>{
  for(const extra of [{controlId:'second'},{value:'free-form'},{observationId:'old'},{sessionId:'other'},{optionId:'unknown'}]){
    const r=await exploreSyntheticForm('training-format',v=>({
      action:'choose-option',controlId:'choice',optionId:'option-one',
      fixtureId:v.fixtureId,observationId:v.observationId,sessionId:v.sessionId,stateDigest:v.stateDigest,...extra,
    }));
    expect(r).toMatchObject({stop:'denied',unverifiedAction:false,requests:1});
    expect(r.graph?.checkpoint.edges).toHaveLength(0);
  }
},30000);
