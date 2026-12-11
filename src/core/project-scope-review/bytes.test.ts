import {generateKeyPairSync,sign} from 'node:crypto';
import {expect,it} from 'vitest';
import {canonicalJson} from '../assets/digest.js';
import {digestTableBytes} from '../table-intake/review.js';
import {prepareProjectScope,projectScopeReviewMessage} from './index.js';
import {inspectScopeHandoffBytes,MAX_SCOPE_HANDOFF_FILE_BYTES} from './bytes.js';
const selection={includedCases:['one'],excludedCases:['two'],roles:['viewer'],targets:['demo'],operations:['observe'],
  forbiddenOperations:[],stopConditions:['before-write'],evidence:[],maxOperations:8,maxDurationMs:400};
const scope=prepareProjectScope('sha256:'+'a'.repeat(64),['one','two'],selection);
const pair=generateKeyPairSync('ed25519'),trust={key:pair.publicKey,reviewerId:'reviewer'};
const message=projectScopeReviewMessage(scope,'reviewer',100,200,'1'.repeat(32));
const receipt=Buffer.from(JSON.stringify({...message,signature:sign(null,Buffer.from(canonicalJson(message)),pair.privateKey).toString('base64url')}));
const a=Buffer.from('{"version":1}\n'),b=Buffer.from('throw Error("不得执行");\r\n');
const plan={packetDigest:scope.packetDigest,scopeDigest:scope.scopeDigest,caseIds:['one'],roles:['viewer'],targets:['demo'],
  operations:['observe'],stopConditions:['before-write'],evidence:[],maxOperations:1,maxDurationMs:100,
  planDigest:digestTableBytes(a),scriptDigest:digestTableBytes(b)};
const check=(args:Partial<typeof plan>={},x:Uint8Array=a,y:Uint8Array=b,t=150)=>inspectScopeHandoffBytes(scope,receipt,trust,{...plan,...args},x,y,t);
it('绑定原始字节，不执行、不确认业务预期、不代替阶段 E 人审',()=>{
  const checked=check();
  expect(checked).toMatchObject({actualPlanOrScriptBytesVerified:true,admission:'review-required',executed:false,
    independentStageEApproval:'not-granted',executionAuthorization:'not-granted',evidenceAuthorization:'not-granted',planSemanticsVerified:false});
  expect(JSON.stringify(checked)).not.toContain('throw Error');
});
it('拒绝单字节、换行、空文件、预算溢出和无效阶段 D 签名范围',()=>{
  for(const [x,y] of [[Buffer.from('{}'),b],[a,Buffer.from(b.toString().replace('\r\n','\n'))],[a,Buffer.alloc(0)],[Buffer.alloc(MAX_SCOPE_HANDOFF_FILE_BYTES+1),b]] as const)
    expect(()=>check({},x,y)).toThrow('file-bytes-rejected');
  expect(()=>check({caseIds:['two']})).toThrow();
  expect(()=>check({scopeDigest:'sha256:'+'d'.repeat(64)})).toThrow();
  expect(()=>check({},a,b,200)).toThrow();
});
it('清单与脚本一同替换形成新的待审交接摘要，而不是既有执行批准',()=>{
  const changed=Buffer.concat([b,Buffer.from(' ')]);
  const review=check({scriptDigest:digestTableBytes(changed)},a,changed);
  expect(review.handoffDigest).not.toBe(check().handoffDigest);
  expect(review.independentStageEApproval).toBe('not-granted');
});
