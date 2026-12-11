import { generateKeyPairSync, sign } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect,it } from 'vitest';
import { canonicalJson } from '../../core/assets/digest.js';
import { prepareProjectScope, projectScopeReviewMessage } from '../../core/project-scope-review/index.js';
import { readExplorerArtifact, saveExplorerArtifact, saveVerifiedExplorerScope } from './storage.js';

it('只保存独立验签且原草案用例集一致的范围回执；不授予执行',()=>{
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'testops-explorer-review-')));
  const {publicKey,privateKey}=generateKeyPairSync('ed25519');
  const trust={reviewerId:'engineering-reviewer',key:publicKey},now=Date.now();
  const selection={includedCases:['demo-case'],excludedCases:[],roles:['guest'],targets:['local'],operations:['observe'],
    forbiddenOperations:[],stopConditions:['before-send'],evidence:[],maxOperations:4,maxDurationMs:5000};
  try{
    const packet=saveExplorerArtifact(root,'packet',{packet:{cases:[{id:'demo-case'}]}});
    const prepared=prepareProjectScope(packet,['demo-case'],selection);
    const receipt=(scope:ReturnType<typeof prepareProjectScope>)=>{
      const msg=projectScopeReviewMessage(scope,trust.reviewerId,now-1,now+2000,'f'.repeat(32));
      return Buffer.from(JSON.stringify({...msg,signature:sign(null,Buffer.from(canonicalJson(msg)),privateKey).toString('base64url')}));
    };
    expect(()=>saveVerifiedExplorerScope(root,prepared,Buffer.from('{}'),trust,now)).toThrow();
    const other=prepareProjectScope(packet,['other-case'],{...selection,includedCases:['other-case']});
    expect(()=>saveVerifiedExplorerScope(root,other,receipt(other),trust,now)).toThrow();
    const id=saveVerifiedExplorerScope(root,prepared,receipt(prepared),trust,now);
    expect(readExplorerArtifact(root,id)).toMatchObject({kind:'scope-receipt',data:{checked:{scopeReview:'verified',executionAuthorization:'not-granted'}}});
  }finally{rmSync(root,{recursive:true,force:true});}
});
it.skipIf(process.platform==='win32')('拒绝他人可写的项目成果父目录',()=>{
  const root=realpathSync.native(mkdtempSync(join(tmpdir(),'testops-explorer-permissions-')));
  try{
    const dir=join(root,'.testops');mkdirSync(dir);chmodSync(dir,0o777);
    expect(()=>saveExplorerArtifact(root,'index',{})).toThrow();
  }finally{rmSync(root,{recursive:true,force:true});}
});
