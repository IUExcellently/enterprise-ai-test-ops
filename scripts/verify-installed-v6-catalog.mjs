/** 从指定新安装目录解析公开 SDK；只用本进程合成材料，不启动执行器。 */
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {createRequire} from 'node:module';
import {resolve,join,relative,sep} from 'node:path';
import {realpathSync} from 'node:fs';
import {pathToFileURL} from 'node:url';
const prefix=process.argv[2];
if(!prefix||process.argv.length!==3)throw Error('用法：node scripts/verify-installed-v6-catalog.mjs <已安装消费者前缀>');
const root=realpathSync(resolve(prefix)),req=createRequire(join(root,'package.json'));
const entry=realpathSync(req.resolve('ai-testops/reviewed-host'));
if(!relative(root,entry).startsWith(['node_modules','ai-testops','dist',''].join(sep)))throw Error('实际 SDK 不在指定安装前缀');
/** @type {unknown} */
const loaded=await import(pathToFileURL(entry).href);
const {prepareV6CatalogReview,preflightReviewedV6Catalog}=/** @type {typeof import('../types/reviewed-host.js')} */ (loaded);
const fixtureBytes=Buffer.from('<main>合成访客</main>'),hash=(/** @type {Uint8Array} */ b)=>'sha256:'+createHash('sha256').update(b).digest('hex');
const pin=hash(fixtureBytes),targetId='synthetic-guest-option';
// 对象成员已按规范键序放置；实际调用方签署的就是这些原始字节。
const catalogBytes=Buffer.from(JSON.stringify({controls:{'提醒':{kind:'checkbox'}},fixtureDigests:{fault:pin,normal:pin,recovery:pin},revision:1,targetId,version:1}));
const approval={reviewerId:'fixture-reviewer',issuedAtMs:1,expiresAtMs:100},key=generateKeyPairSync('ed25519');
const trust={reviewerId:approval.reviewerId,publicKeyPem:String(key.publicKey.export({format:'pem',type:'spki'})),catalogDigest:hash(catalogBytes)};
const {signingBytesBase64}=prepareV6CatalogReview(catalogBytes,approval);
const signature=sign(null,Buffer.from(signingBytesBase64,'base64'),key.privateKey).toString('base64url');
const plan={targetId,version:6,maxOperations:2,operations:[{kind:'set-checked',stepId:'s',label:'提醒',fromChecked:false,checked:true}],
  assertions:[{id:'a',stepId:'s',label:'提醒',kind:'checked',expected:true}]};
const input={catalogBytes,fixtureBytes,mode:/** @type {const} */('normal'),plan,stepIds:['s'],signature,approval};
const result=preflightReviewedV6Catalog(input,trust,2);
assert.equal(result.executionAuthorized,false);assert.equal(result.evidenceAuthorized,false);assert.equal(result.status,'verified-preflight');
assert.equal(result.stepCount,1);
assert.throws(()=>preflightReviewedV6Catalog({...input,fixtureBytes:Buffer.from('drift')},trust,2));
assert.throws(()=>preflightReviewedV6Catalog(input,trust,100));
process.stdout.write(JSON.stringify({source:'installed-reviewed-host',status:result.status,negativeChecks:2,executionAuthorized:false,evidenceAuthorized:false})+'\n');
