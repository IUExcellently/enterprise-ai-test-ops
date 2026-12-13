import {generateKeyPairSync,randomUUID,sign} from 'node:crypto';
import {mkdtempSync,realpathSync,mkdirSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {expect,it} from 'vitest';
import {createAssetId} from '../../core/assets/index.js';
import {executeNativeOwnedApi,prepareNativeOwnedApi,verifyNativeOwnedApi,type NativeOwnedApiScope} from './native-owned-api.js';

// 仅测试临时工程目录和即时生成的替身身份，不是产品用户或企业环境授权。
function setup(mode:NativeOwnedApiScope['mode'],catalog:NativeOwnedApiScope['catalog']='rooms'){
 const root=realpathSync(mkdtempSync(join(tmpdir(),'owned-engineering-'))),now=new Date().toISOString();
 const s:NativeOwnedApiScope={runId:createAssetId('TestRun'),catalog,mode,nonce:randomUUID(),notBefore:new Date(Date.now()-10000).toISOString(),notAfter:new Date(Date.now()+60000).toISOString(),
  caseId:'tc-owned-'+catalog,gateId:'gate-owned',assetsDirectory:join(root,'assets'),ledgerDirectory:join(root,'ledger'),runsDirectory:join(root,'runs')};
 for(const p of [s.assetsDirectory,s.ledgerDirectory,s.runsDirectory])mkdirSync(p,{mode:0o700});
 const h={schemaVersion:1,version:1,origin:{method:'manual',createdBy:{type:'human',id:'synthetic-designer'},createdAt:now},review:{status:'approved',approval:{by:{type:'human',id:'synthetic-case-reviewer'},at:now,scope:'single'}}};
 const put=(doc:object&{id:string})=>writeFileSync(join(s.assetsDirectory,doc.id+'.json'),JSON.stringify({...h,...doc}),{mode:0o600});
 put({id:s.caseId,kind:'TestCase',title:'合成房间回环',testType:'api',priority:'high',labels:['owned-api-'+catalog],covers:[{id:'ac-owned',version:1}],steps:['find','detail','related','independent'].map(id=>({id,action:id}))} as object&{id:string});
 put({id:'req-owned',kind:'Requirement',title:'合成房间',priority:'high'} as object&{id:string});
 put({id:'ac-owned',kind:'AcceptanceCriterion',requirement:{id:'req-owned',version:1},title:'合成房间状态',statement:'合成只读操作得到指定状态',priority:'high',verification:'automated'} as object&{id:string});
 put({id:s.gateId,kind:'QualityGatePolicy',title:'合成门禁',rules:[{id:'all-passed',type:'cases-passed',level:'blocking',params:{}},{id:'all-evidence',type:'required-evidence',level:'blocking',params:{testTypes:['api'],evidenceTypes:['other']}}]} as object&{id:string});
 const a=generateKeyPairSync('ed25519'),b=generateKeyPairSync('ed25519'),t={runReviewer:'synthetic-run',evidenceReviewer:'synthetic-evidence',runKey:a.publicKey,evidenceKey:b.publicKey};
 return {root,s,t,signatures:()=>{const v=prepareNativeOwnedApi(s,t);return {run:sign(null,v.run,a.privateKey).toString('base64'),evidence:sign(null,v.evidence,b.privateKey).toString('base64')};}};
}
it('否决缺失采证签名、换轮和同一密钥，不产生任何运行或许可消费',async()=>{
 const f=setup('normal');try{const sig=f.signatures();expect(verifyNativeOwnedApi(f.s,f.t,sig)).toBe(true);
 await expect(executeNativeOwnedApi(f.s,f.t,{...sig,evidence:sig.run})).rejects.toThrow();
 await expect(executeNativeOwnedApi({...f.s,mode:'fault'},f.t,sig)).rejects.toThrow();
 expect(()=>prepareNativeOwnedApi(f.s,{...f.t,evidenceKey:f.t.runKey})).toThrow();
 await expect(executeNativeOwnedApi({...f.s,baseUrl:'invalid'} as NativeOwnedApiScope,f.t,sig)).rejects.toThrow();
 expect(readdirSync(f.s.runsDirectory)).toEqual([]);expect(readdirSync(f.s.ledgerDirectory)).toEqual([]);
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
it.skipIf(process.env.TESTOPS_OWNED_API_ENGINEERING!=='1').each((['rooms','workorders'] as const).flatMap(catalog=>(['normal','fault','recovery'] as const).map(mode=>({catalog,mode}))))('独立工程替身：$catalog/$mode 真实回环、门禁与一次性',async ({catalog,mode})=>{
 const f=setup(mode,catalog);try{const sig=f.signatures(),r=await executeNativeOwnedApi(f.s,f.t,sig);
 expect(r.status).toBe('completed');expect(r.gate).toBe(mode==='fault'?'blocked':'passed');expect(readdirSync(join(r.dir,'evidence'))).toHaveLength(1);
 await expect(executeNativeOwnedApi(f.s,f.t,sig)).rejects.toThrow();
 }finally{rmSync(f.root,{recursive:true,force:true});}
});
