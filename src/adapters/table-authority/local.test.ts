import { generateKeyPairSync, sign } from 'node:crypto';
import { expect, it } from 'vitest';
import { canonicalJson } from '../../core/assets/index.js';
import { parseTableTrust, verifyTableGrant } from './local.js';

it('独立签名绑定确切的审核摘要、轮次和期限，拒绝替换公钥或审批字段',()=>{
  const signer=generateKeyPairSync('ed25519'), other=generateKeyPairSync('ed25519');
  const wire=(x:unknown)=>Buffer.from(JSON.stringify(x));
  const trust=(key:typeof signer.publicKey)=>wire({version:1,runnerUid:505,reviewerId:'independent-reviewer',
    reviewerPublicKey:key.export({type:'spki',format:'pem'})});
  const authority=parseTableTrust(trust(signer.publicKey),505);
  expect(()=>parseTableTrust(trust(signer.publicKey),501)).toThrow();
  const now=Date.parse('2026-12-11T00:05:00.000Z');
  const scope={authority:'ai-testops-table-consumer-v1',reviewDigest:'sha256:'+'a'.repeat(64),nonce:'b'.repeat(32),round:2,
    approvedAt:'2026-12-11T00:00:00.000Z',expiresAt:'2026-12-11T00:30:00.000Z'};
  const signature=sign(null,Buffer.from(canonicalJson(scope)),signer.privateKey).toString('base64url');
  const grant={...scope,signature};
  expect(verifyTableGrant(wire(grant),authority,scope.reviewDigest,now)).toMatchObject({round:2,reviewerId:'independent-reviewer'});
  for(const changed of [{...grant,round:1},{...grant,nonce:'c'.repeat(32)},{...grant,approved:true},
    {...grant,expiresAt:'2026-12-11T00:31:00.000Z'},{...grant,signature:'a'.repeat(86)}]){
    expect(()=>verifyTableGrant(wire(changed),authority,scope.reviewDigest,now)).toThrow();
  }
  expect(()=>verifyTableGrant(wire(grant),parseTableTrust(trust(other.publicKey),505),scope.reviewDigest,now)).toThrow();
  expect(()=>verifyTableGrant(wire(grant),authority,'sha256:'+'c'.repeat(64),now)).toThrow();
  expect(()=>verifyTableGrant(wire(grant),authority,scope.reviewDigest,Date.parse(scope.expiresAt))).toThrow();
});
