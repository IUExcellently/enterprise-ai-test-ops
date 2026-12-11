import {generateKeyPairSync, sign} from 'node:crypto';
import {it, expect} from 'vitest';
import {prepareProjectScope} from './index.js';
import {prepareDetachedScopeReview, verifyDetachedScopeReview} from './detached.js';

const mk = (maxOperations = 3) => prepareProjectScope('sha256:' + 'a'.repeat(64), ['A','B'], {
  includedCases:['A'], excludedCases:['B'], roles:['reader'], targets:['fixture'], operations:['observe'],
  forbiddenOperations:[], stopConditions:['on-selection'], evidence:[], maxOperations, maxDurationMs:5000,
});
it('人工看到纳入、排除及默认禁止条件；外部签名只验证范围', () => {
  const s = mk(), material = prepareDetachedScopeReview(s,'human',100,200,'c'.repeat(32));
  for (const text of ['纳入用例：A','排除用例：B','on-selection','send','不确认 AI 推断']) expect(material.reviewText).toContain(text);
  const {privateKey,publicKey} = generateKeyPairSync('ed25519');
  const signature = sign(null,Buffer.from(material.signingBytesBase64,'base64'),privateKey).toString('base64url');
  const receipt = Buffer.from(JSON.stringify({...material.message,signature}));
  const trust = {reviewerId:'human',publicKeyPem:publicKey.export({format:'pem',type:'spki'}).toString()};
  expect(verifyDetachedScopeReview(s,receipt,trust,150)).toMatchObject({scopeReview:'verified',executionAuthorization:'not-granted',expectationConfirmation:'not-granted'});
  for(const verify of [
    () => verifyDetachedScopeReview(s,receipt,trust,200),
    () => verifyDetachedScopeReview(mk(4),receipt,trust,150),
    () => verifyDetachedScopeReview(s,receipt,{...trust,publicKeyPem:privateKey.export({format:'pem',type:'pkcs8'}).toString()},150),
    () => verifyDetachedScopeReview(s,receipt,{...trust,publicKeyPem:trust.publicKeyPem + trust.publicKeyPem},150),
  ]) expect(verify).toThrow();
});
