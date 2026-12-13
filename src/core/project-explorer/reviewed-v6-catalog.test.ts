import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {expect,it} from 'vitest';
import {canonicalJson} from '../assets/digest.js';
import {prepareV6CatalogReview,preflightReviewedV6Catalog} from './reviewed-v6-catalog.js';

const fixtureBytes=Buffer.from('<main>合成登记</main>'),hash=(b:Buffer)=>'sha256:'+createHash('sha256').update(b).digest('hex');
const keys=generateKeyPairSync('ed25519'),publicKeyPem=String(keys.publicKey.export({format:'pem',type:'spki'}));
const approval={reviewerId:'catalog-reviewer',issuedAtMs:1,expiresAtMs:501},targetId='synthetic-registration';
const raw={version:1,targetId,revision:1,fixtureDigests:{normal:hash(fixtureBytes),fault:hash(Buffer.from('fault')),recovery:hash(fixtureBytes)},
  controls:{'通知':{kind:'checkbox'}}};
const catalogBytes=Buffer.from(canonicalJson(raw));
const prepared=prepareV6CatalogReview(catalogBytes,approval);
const signature=sign(null,Buffer.from(prepared.signingBytesBase64,'base64'),keys.privateKey).toString('base64url');
const plan={targetId,version:6,maxOperations:2,operations:[{stepId:'s',kind:'set-checked',label:'通知',fromChecked:false,checked:true}],
  assertions:[{id:'a',stepId:'s',label:'通知',kind:'checked',expected:true}]};
const input={catalogBytes,fixtureBytes,mode:'normal' as const,plan,stepIds:['s'],approval,signature};
const trust={catalogDigest:hash(catalogBytes),reviewerId:approval.reviewerId,publicKeyPem};
it('新增独立审核的目标无需注册到旧执行器；预检不产生运行及采证许可',()=>{
  expect(preflightReviewedV6Catalog(input,trust,500)).toMatchObject({targetId,revision:1,stepCount:1,executionAuthorized:false,evidenceAuthorized:false});
});
it('拒绝目标、能力、版本、选定目录、目标字节、签名、独立公钥及时间漂移',()=>{
  for(const patch of [{plan:{...plan,targetId:'synthetic-else'}},{plan:{...plan,catalog:raw.controls}},{plan:{...plan,url:'external'}},{plan:{...plan,operations:[{...plan.operations[0],label:'删除'}]}},
    {catalogBytes:Buffer.from(canonicalJson({...raw,revision:2}))},{mode:'fault' as const},{fixtureBytes:Buffer.from('other')},
    {signature:'A'.repeat(86)}])expect(()=>preflightReviewedV6Catalog({...input,...patch},trust,500)).toThrow();
  for(const patch of [{catalogDigest:'sha256:'+'a'.repeat(64)},{reviewerId:'alternate'},
    {publicKeyPem:String(generateKeyPairSync('ed25519').publicKey.export({format:'pem',type:'spki'}))}])
    expect(()=>preflightReviewedV6Catalog(input,{...trust,...patch},500)).toThrow();
  for(const now of [0,501,NaN])expect(()=>preflightReviewedV6Catalog(input,trust,now)).toThrow();
});
it('拒绝目录的额外字段、重复 JSON 键、未定义控件、非合成目标、超长时窗',()=>{
  for(const bytes of [Buffer.from(canonicalJson({...raw,url:'file:///x'})),Buffer.from(catalogBytes.toString().replace('"revision":1','"revision":0,"revision":1')),
    Buffer.from(canonicalJson({...raw,controls:{'提交':{kind:'script'}}})),Buffer.from(canonicalJson({...raw,targetId:'ordinary'}))])
    expect(()=>prepareV6CatalogReview(bytes,approval)).toThrow();
  expect(()=>prepareV6CatalogReview(catalogBytes,{...approval,expiresAtMs:86400002})).toThrow();
});
