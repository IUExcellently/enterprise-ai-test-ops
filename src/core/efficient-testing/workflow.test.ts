import {describe,expect,it} from 'vitest';
import {prepareWorkflow} from './workflow.js';

const d=(key:string)=>'sha256:'+key.repeat(64);
const start={version:1,projectDigest:d('a'),policyDigest:d('b'),runtimeDigest:d('c'),reviewerDigest:d('d'),
  sourceDigest:null,oracleDigest:null,planDigest:null,scriptDigest:null,reviewDigest:null,
  admissionDigest:null,hostDigest:null,reportDigest:null,dispatch:'not-submitted'};
const ready={...start,sourceDigest:d('1'),oracleDigest:d('2'),planDigest:d('3'),scriptDigest:d('4'),
  reviewDigest:d('5'),admissionDigest:d('6'),hostDigest:d('7')};
describe('宿主接续只指路，不执行也不验签',()=>{
  it('材料逐步补齐，持久化后恢复，报告仍需对账',()=>{
    let cursor=prepareWorkflow(start);
    expect(cursor.nextAction).toBe('index-source');
    for(const [patch,action] of [
      [{sourceDigest:d('1')},'bind-independent-oracle'],
      [{oracleDigest:d('2')},'compile-web'],
      [{planDigest:d('3'),scriptDigest:d('4')},'preflight-web-v2'],
      [{reviewDigest:d('5')},'request-independent-admission'],
      [{admissionDigest:d('6')},'check-protected-host'],
      [{hostDigest:d('7')},'verify-admission-and-host'],
      [{dispatch:'submitted'},'reconcile-submission'],
      [{dispatch:'recorded'},'read-native-report'],
      [{reportDigest:d('8')},'verify-native-report-and-gate']
    ] as const){
      cursor=prepareWorkflow({...cursor.snapshot,...patch},JSON.parse(JSON.stringify(cursor)));
      expect(cursor).toMatchObject({nextAction:action,executionAuthorized:false,evidenceAuthorized:false,
        dispatchAllowed:false,replayAllowed:false});
    }
  });
  it('不明提交禁止自动重放，拒绝改变任一已绑定摘要',()=>{
    const data={...ready,dispatch:'unknown'};
    const prior=prepareWorkflow(data);
    expect(prior.state).toBe('blocked');
    expect(()=>prepareWorkflow(ready,prior)).toThrow();
    expect(()=>prepareWorkflow({...ready,dispatch:'submitted'},prior)).toThrow();
    for(const key of Object.keys(data).filter(k=>k.endsWith('Digest'))){
      expect(()=>prepareWorkflow({...data,[key]:d('f')},prior)).toThrow();
    }
  });
  it('拒绝空洞、同源预期、未知字段及篡改游标',()=>{
    for(const bad of [{...start,dispatch:'submitted'},{...ready,sourceDigest:d('2')},
      {...ready,scriptDigest:null},{...ready,reviewDigest:null},{...ready,token:'x'}])
      expect(()=>prepareWorkflow(bad)).toThrow();
    const saved=prepareWorkflow(ready);
    for(const patch of [{snapshotDigest:d('0')},{executionAuthorized:true},{nextAction:'run'}])
      expect(()=>prepareWorkflow(ready,{...saved,...patch})).toThrow();
  });
});
