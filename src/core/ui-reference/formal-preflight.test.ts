import {createHash,generateKeyPairSync} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {preflightFormalUi} from './formal-preflight.js';
import {formalUiTestSample as sample} from './__fixtures__/formal-ui-input.js';
const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v));
const sha=(v:Uint8Array)=>'sha256:'+createHash('sha256').update(v).digest('hex');
describe('正式 UI 资产预检：不授予执行、采证或门禁',()=>{
  it('独立原件、用例、计划与结构化指标均匹配，仅可提交审签',()=>{
    expect(preflightFormalUi(sample().entry)).toMatchObject({executionAuthorized:false,evidenceAuthorized:false,formalGate:'not-run',nativeRunId:null});
  });
  it('原件、用例文件、实际计划字节、独立参考签名或组件漂移时拒绝',()=>{
    for(const f of ['original','caseBytes','planBytes'] as const){const {entry}=sample();entry[f]=Buffer.concat([entry[f],Buffer.from(' ')]);expect(()=>preflightFormalUi(entry)).toThrow();}
    const {entry}=sample();entry.referenceKey=generateKeyPairSync('ed25519').publicKey;expect(()=>preflightFormalUi(entry)).toThrow();
    const a=sample().entry;a.trusted.collectorDigest=a.trusted.executorDigest;expect(()=>preflightFormalUi(a)).toThrow();
  });
  it('拒绝照片、缺指标、替换控件、未覆盖用例步骤、视口或状态漂移及未知字段，即使更新计划摘要',()=>{
    for(const delta of [{evidence:['structured-observation','screenshot']},{assertions:[]},{assertions:[{id:'w',stepId:'another',actualId:'results',metric:'width'}]},
      {viewport:'mobile'},{pageState:'after-search'},{selector:'*'}]){
      const {entry,plan}=sample();entry.planBytes=bytes({...plan,...delta});entry.trusted.planDigest=sha(entry.planBytes);
      expect(()=>preflightFormalUi(entry)).toThrow();
    }
  });
});
