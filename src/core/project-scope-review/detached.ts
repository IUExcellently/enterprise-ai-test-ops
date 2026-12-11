import { createPublicKey } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { prepareProjectScope, projectScopeReviewMessage, verifyProjectScopeReview } from './index.js';

type Prepared = ReturnType<typeof prepareProjectScope>;
const list = (items: readonly string[]) => items.length ? items.join('、') : '无';

/** 供人工逐项校对。签署字节只由既有协议生成，展示文本不替代签名。 */
export function prepareDetachedScopeReview(prepared: Prepared, reviewerId: string, issuedAtMs: number, expiresAtMs: number, nonce: string) {
  const message = projectScopeReviewMessage(prepared, reviewerId, issuedAtMs, expiresAtMs, nonce);
  const scope = prepareProjectScope(prepared.packetDigest, prepared.knownCaseIds, prepared.scope).scope;
  const rows = [
    ['纳入用例', scope.includedCases], ['排除用例', scope.excludedCases], ['测试角色', scope.roles],
    ['逻辑目标', scope.targets], ['允许操作', scope.operations], ['禁止操作', scope.forbiddenOperations],
    ['停止条件', scope.stopConditions], ['候选证据', scope.evidence], ['模块', scope.moduleIds],
    ['页面', scope.pageIds], ['优先级', scope.priorities], ['测试类型', scope.testTypes],
    ['账号引用', scope.accountRefs], ['设备', scope.devices], ['接口引用', scope.apiRefs],
  ] as const;
  const reviewText = [
    'D 阶段：人工范围复核（不批准运行）', '审核者：' + message.reviewerId,
    '草案摘要：' + message.packetDigest, '范围摘要：' + message.scopeDigest,
    ...rows.map(([label, items]) => label + '：' + list(items)),
    '最大操作次数：' + scope.maxOperations, '最大时长（毫秒）：' + scope.maxDurationMs,
    '签发及失效时间（Unix 毫秒，右端不含）：' + issuedAtMs + ' / ' + expiresAtMs,
    '审签材料标识：' + nonce,
    '范围签名不确认 AI 推断、页面观察或业务预期，不授权执行、采集证据或主动安全探测。',
  ].join('\n');
  return { reviewText, message, signingBytesBase64: Buffer.from(canonicalJson(message), 'utf8').toString('base64'),
    expectationConfirmation: 'not-granted' as const, executionAuthorization: 'not-granted' as const };
}

/** 信任材料由独立宿主提供，不从提案或回执读取；只接受一个规范 SPKI 公钥，拒绝私钥。 */
export function explicitScopePublicTrust(trust: {reviewerId: string; publicKeyPem: string}) {
  if (!trust || typeof trust.publicKeyPem !== 'string' || trust.publicKeyPem.length > 1024) throw Error('project-review-public-key-rejected');
  const pem = trust.publicKeyPem.replace(/\r\n/g, '\n').trimEnd();
  if (!/^-----BEGIN PUBLIC KEY-----\n[A-Za-z0-9+/=\n]+\n-----END PUBLIC KEY-----$/u.test(pem)) throw Error('project-review-public-key-rejected');
  const key = createPublicKey(pem);
  if (key.asymmetricKeyType !== 'ed25519' || key.export({type:'spki',format:'pem'}).toString().trimEnd() !== pem) throw Error('project-review-public-key-rejected');
  return {key, reviewerId: trust.reviewerId};
}

export function verifyDetachedScopeReview(prepared: Prepared, receiptBytes: Uint8Array, trust: {reviewerId: string; publicKeyPem: string}, now: number) {
  return { ...verifyProjectScopeReview(prepared, receiptBytes, explicitScopePublicTrust(trust), now),
    expectationConfirmation: 'not-granted' as const };
}
