import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {mkdtempSync,realpathSync,mkdirSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it} from 'vitest';
import {startNativeHttpLocalHost} from './native-http-local-host.js';
import {callReviewedRuntime} from './reviewed-runtime-client.js';
import {createAssetId} from '../../core/assets/index.js';
import {executeNativeHttp,prepareNativeHttp,verifyNativeHttp,type NativeHttpScope,type NativeHttpTarget} from './native-http.js';

// 仅测试临时工程目录和即时生成的替身身份，不是产品用户或企业环境授权。
function setup(kind:NativeHttpTarget['kind']){
 const origin='http://127.0.0.1:31992',catalog='independent-demo';
 const fixture=(value:unknown)=>Buffer.from(JSON.stringify(value));
 const param=kind==='independent-dataset';
 const catalogBytes=fixture({version:1,id:catalog,operations:[{id:'view',input:param?{values:['a','b']}:null,fields:{'/available':{values:[true,false]}},
   routes:param?[{argument:'a',path:'/synthetic/a'},{argument:'b',path:'/synthetic/b'}]:[{argument:null,path:'/synthetic/view'}]}]});
 const planBytes=fixture({id:'demo-review',steps:[{id:'view',operation:'view',needs:[],argument:param?{literal:'a'}:null,
   expectStatus:200,assertions:[{pointer:'/available',equals:true}]}]});
 const data:NativeHttpTarget=kind==='defensive-cache'?{kind,origin}
  :kind==='synthetic-bearer'?{kind,origin:'https://127.0.0.1:31992',caPem:'-----BEGIN CERTIFICATE-----',secretRef:'synthetic-ref-demo'}
  :kind==='independent-dataset'?{kind,origin,catalogBytes,planBytes,rowKey:'a',
    datasetBytes:fixture({version:1,id:'example',rows:[{key:'a',value:'a'},{key:'b',value:'b'}]}),mappingBytes:fixture({version:1,step:'view'})}
  :{kind,origin,catalogBytes,planBytes};
 const stepIds=kind==='defensive-cache'?['check-cache']:kind==='synthetic-bearer'?['check-auth']:['view'];
 const labels=[kind==='defensive-cache'?'defensive-cache-policy':kind==='synthetic-bearer'?'independent-api-synthetic-bearer':kind+'-'+catalog];

 const root=realpathSync(mkdtempSync(join(tmpdir(),'owned-engineering-'))),now=new Date().toISOString();
 const s:NativeHttpScope={runId:createAssetId('TestRun'),nonce:randomUUID(),notBefore:new Date(Date.now()-10000).toISOString(),notAfter:new Date(Date.now()+60000).toISOString(),
  caseId:'tc-owned-'+catalog,gateId:'gate-owned',assetsDirectory:join(root,'assets'),ledgerDirectory:join(root,'ledger'),runsDirectory:join(root,'runs')};
 for(const p of [s.assetsDirectory,s.ledgerDirectory,s.runsDirectory])mkdirSync(p,{mode:0o700});
 const h={schemaVersion:1,version:1,origin:{method:'manual',createdBy:{type:'human',id:'synthetic-designer'},createdAt:now},review:{status:'approved',approval:{by:{type:'human',id:'synthetic-case-reviewer'},at:now,scope:'single'}}};
 const put=(doc:object&{id:string})=>writeFileSync(join(s.assetsDirectory,doc.id+'.json'),JSON.stringify({...h,...doc}),{mode:0o600});
 put({id:s.caseId,kind:'TestCase',title:'合成房间回环',testType:'api',priority:'high',labels,links:kind==='defensive-cache'?[{system:'defensive-control',key:'cache.no-store'}]:[],covers:[{id:'ac-owned',version:1}],steps:stepIds.map(id=>({id,action:id}))} as object&{id:string});
 put({id:'req-owned',kind:'Requirement',title:'合成房间',priority:'high'} as object&{id:string});
 put({id:'ac-owned',kind:'AcceptanceCriterion',requirement:{id:'req-owned',version:1},title:'合成房间状态',statement:'合成只读操作得到指定状态',priority:'high',verification:'automated'} as object&{id:string});
 put({id:s.gateId,kind:'QualityGatePolicy',title:'合成门禁',rules:[{id:'all-passed',type:'cases-passed',level:'blocking',params:{}},{id:'all-evidence',type:'required-evidence',level:'blocking',params:{testTypes:['api'],evidenceTypes:['other']}}]} as object&{id:string});
 const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),t={runReviewer:'synthetic-run',evidenceReviewer:'synthetic-evidence',runKey:a.publicKey,evidenceKey:b.publicKey};
 return {root,s,t,data,signatures:()=>{const v=prepareNativeHttp(s,t,data);return {run:sign(null,v.run,a.privateKey).toString('base64'),evidence:sign(null,v.evidence,b.privateKey).toString('base64')};}};
}
it('独立 API：签名绑定真实目标端点、目录及计划原字节；无效许可不写记录、不消费',async()=>{
 const f=setup('independent-api');try{
  const sig=f.signatures();expect(verifyNativeHttp(f.s,f.t,sig,f.data)).toBe(true);
  if(f.data.kind!=='independent-api')throw Error('wrong-fixture');
  const invalid=[
    {...f.data,origin:'http://127.0.0.1:31993'},
    {...f.data,catalogBytes:Buffer.concat([f.data.catalogBytes,Buffer.from(' ')])},
    {...f.data,planBytes:Buffer.concat([f.data.planBytes,Buffer.from(' ')])},
    {...f.data,extra:'wrong'},
  ];
  for(const other of invalid)await expect(executeNativeHttp(f.s,f.t,sig,other)).rejects.toThrow();
  await expect(executeNativeHttp(f.s,f.t,{...sig,evidence:sig.run},f.data)).rejects.toThrow();
  expect(readdirSync(f.s.runsDirectory)).toEqual([]);expect(readdirSync(f.s.ledgerDirectory)).toEqual([]);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
it('防御控制：执行与采证用途隔离，普通 API 资产与签署不能替代',()=>{
 const f=setup('defensive-cache');const g=setup('independent-api');try{
  const prepared=prepareNativeHttp(f.s,f.t,f.data);
  expect((JSON.parse(prepared.run.toString()) as {purpose:string}).purpose).toBe('defensive-cache-v1:execute');
  expect((JSON.parse(prepared.evidence.toString()) as {purpose:string}).purpose).toBe('defensive-cache-v1:collect');
  expect(prepared.catalog.stepExpectations).toEqual([{id:'check-cache',assertions:2}]);
  const sig=f.signatures();expect(verifyNativeHttp(f.s,f.t,sig,f.data)).toBe(true);
  expect(()=>prepareNativeHttp(g.s,g.t,f.data)).toThrow();
  expect(()=>verifyNativeHttp(f.s,f.t,g.signatures(),f.data)).toThrow();
  expect(readdirSync(f.s.runsDirectory)).toEqual([]);expect(readdirSync(f.s.ledgerDirectory)).toEqual([]);
 }finally{rmSync(f.root,{recursive:true,force:true});rmSync(g.root,{recursive:true,force:true});}
});

it.skipIf(process.env.TESTOPS_NATIVE_HTTP_READINESS!=='1')('私有消费端只读状态不执行、不登记正式记录，也不消费签署',async()=>{
 const f=setup('defensive-cache');
 const directory=join(f.root,'ctl');
 mkdirSync(directory,{mode:0o700});
 try{
  const host=await startNativeHttpLocalHost({directory,taskId:'defensive-readiness',scope:f.s,trust:f.t,
    signatures:f.signatures(),target:f.data});
  try{
   expect(await callReviewedRuntime('status',host.endpoint)).toEqual({ok:true,state:'ready'});
   expect(readdirSync(f.s.runsDirectory)).toEqual([]);
   expect(readdirSync(f.s.ledgerDirectory)).toEqual([]);
  }finally{await host.close();}
 }finally{rmSync(f.root,{recursive:true,force:true});}
});

it('HTTPS 认证签署限定目标、CA 和合成引用；未配置可信 resolver 不消费许可',async()=>{
 const f=setup('synthetic-bearer');try{
  if(f.data.kind!=='synthetic-bearer')throw Error('wrong-fixture');
  const sig=f.signatures(),pre=prepareNativeHttp(f.s,f.t,f.data);
  expect(pre.run.toString()).toContain('synthetic-ref-demo');
  expect(pre.run.toString()).not.toContain('BEGIN CERTIFICATE');
  expect(verifyNativeHttp(f.s,f.t,sig,f.data)).toBe(true);
  for(const change of [{secretRef:'synthetic-ref-other'},{caPem:f.data.caPem+'x'},{origin:'http://127.0.0.1:31992'}])
    expect(()=>verifyNativeHttp(f.s,f.t,sig,{...f.data,...change})).toThrow();
  await expect(executeNativeHttp(f.s,f.t,sig,f.data)).rejects.toThrow();
  expect(readdirSync(f.s.runsDirectory)).toEqual([]);expect(readdirSync(f.s.ledgerDirectory)).toEqual([]);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
it('外部 JSON 原件、行键及重新派生结果参与签署，不替换审核断言',()=>{
 const f=setup('independent-dataset');try{
  if(f.data.kind!=='independent-dataset')throw Error('wrong-fixture');
  const sig=f.signatures(),pre=prepareNativeHttp(f.s,f.t,f.data);
  expect(pre.run.toString()).toContain('/rows/0');
  expect(verifyNativeHttp(f.s,f.t,sig,f.data)).toBe(true);
  for(const change of [{rowKey:'b'},{datasetBytes:Buffer.concat([f.data.datasetBytes,Buffer.from(' ')])},
    {mappingBytes:Buffer.concat([f.data.mappingBytes,Buffer.from(' ')])}])
    expect(()=>verifyNativeHttp(f.s,f.t,sig,{...f.data,...change})).toThrow();
  expect(readdirSync(f.s.runsDirectory)).toEqual([]);expect(readdirSync(f.s.ledgerDirectory)).toEqual([]);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
