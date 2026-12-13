import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {mkdtempSync,realpathSync,mkdirSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it} from 'vitest';
import {courseCatalogBytes} from '../../adapters/http-api/course-catalog.js';
import {prepareRegisteredCatalog} from '../../adapters/http-api/registered-catalog-http.js';
import {createAssetId} from '../../core/assets/index.js';
import {executeNativeCatalogApi,prepareNativeCatalogApi,verifyNativeCatalogApi,type NativeCatalogApiScope} from './native-catalog-api.js';

// 仅测试临时工程目录和即时生成的替身身份，不是产品用户或企业环境授权。
function setup(){
 const data=courseCatalogBytes(),{id:catalog,stepIds}=prepareRegisteredCatalog(data);
 const root=realpathSync(mkdtempSync(join(tmpdir(),'owned-engineering-'))),now=new Date().toISOString();
 const s:NativeCatalogApiScope={runId:createAssetId('TestRun'),nonce:randomUUID(),notBefore:new Date(Date.now()-10000).toISOString(),notAfter:new Date(Date.now()+60000).toISOString(),
  caseId:'tc-owned-'+catalog,gateId:'gate-owned',assetsDirectory:join(root,'assets'),ledgerDirectory:join(root,'ledger'),runsDirectory:join(root,'runs')};
 for(const p of [s.assetsDirectory,s.ledgerDirectory,s.runsDirectory])mkdirSync(p,{mode:0o700});
 const h={schemaVersion:1,version:1,origin:{method:'manual',createdBy:{type:'human',id:'synthetic-designer'},createdAt:now},review:{status:'approved',approval:{by:{type:'human',id:'synthetic-case-reviewer'},at:now,scope:'single'}}};
 const put=(doc:object&{id:string})=>writeFileSync(join(s.assetsDirectory,doc.id+'.json'),JSON.stringify({...h,...doc}),{mode:0o600});
 put({id:s.caseId,kind:'TestCase',title:'合成房间回环',testType:'api',priority:'high',labels:['registered-api-'+catalog],covers:[{id:'ac-owned',version:1}],steps:stepIds.map(id=>({id,action:id}))} as object&{id:string});
 put({id:'req-owned',kind:'Requirement',title:'合成房间',priority:'high'} as object&{id:string});
 put({id:'ac-owned',kind:'AcceptanceCriterion',requirement:{id:'req-owned',version:1},title:'合成房间状态',statement:'合成只读操作得到指定状态',priority:'high',verification:'automated'} as object&{id:string});
 put({id:s.gateId,kind:'QualityGatePolicy',title:'合成门禁',rules:[{id:'all-passed',type:'cases-passed',level:'blocking',params:{}},{id:'all-evidence',type:'required-evidence',level:'blocking',params:{testTypes:['api'],evidenceTypes:['other']}}]} as object&{id:string});
 const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),t={runReviewer:'synthetic-run',evidenceReviewer:'synthetic-evidence',runKey:a.publicKey,evidenceKey:b.publicKey};
 return {root,s,t,data,signatures:()=>{const v=prepareNativeCatalogApi(s,t,data);return {run:sign(null,v.run,a.privateKey).toString('base64'),evidence:sign(null,v.evidence,b.privateKey).toString('base64')};}};
}
it('只读预审：签名绑定原始目录字节、运行范围及独立采证身份；拒绝不写入、不消费',async()=>{
 const f=setup();try{
  const sig=f.signatures();expect(verifyNativeCatalogApi(f.s,f.t,sig,f.data)).toBe(true);
  const variants=[Buffer.concat([f.data,Buffer.from(' ')]),Buffer.from('{}')];
  for(const other of variants)await expect(executeNativeCatalogApi(f.s,f.t,sig,other)).rejects.toThrow();
  await expect(executeNativeCatalogApi(f.s,f.t,{...sig,evidence:sig.run},f.data)).rejects.toThrow();
  await expect(executeNativeCatalogApi({...f.s,runId:createAssetId('TestRun')},f.t,sig,f.data)).rejects.toThrow();
  expect(()=>prepareNativeCatalogApi(f.s,{...f.t,evidenceKey:f.t.runKey},f.data)).toThrow();
  await expect(executeNativeCatalogApi({...f.s,baseUrl:'invalid'} as NativeCatalogApiScope,f.t,sig,f.data)).rejects.toThrow();
  expect(readdirSync(f.s.runsDirectory)).toEqual([]);expect(readdirSync(f.s.ledgerDirectory)).toEqual([]);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
