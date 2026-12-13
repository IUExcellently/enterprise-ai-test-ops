/** 仅从指定安装前缀解析公共子路径；合成材料不授予执行与采证。 */
import assert from 'node:assert/strict';
import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join,relative,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';

if(process.argv.length!==3||!process.argv[2])throw Error('请指定待验的消费者安装前缀');
const prefix=realpathSync(resolve(process.argv[2])),req=createRequire(join(prefix,'package.json'));
const load=async(/** @type {string} */ spec)=>{
  const file=realpathSync(req.resolve(spec));
  if(!relative(prefix,file).startsWith(['node_modules','ai-testops','dist',''].join(sep)))throw Error('未解析到安装包');
  /** @type {unknown} */
  const result=await import(pathToFileURL(file).href);
  return result;
};
const {preflightFormalUi}=/** @type {typeof import('../types/formal-ui-preflight.js')} */(await load('ai-testops/ui-reference/formal-preflight'));
const {digestUiFidelityReference,uiFidelityReviewBytes}=/** @type {typeof import('../types/ui-fidelity.js')} */(await load('ai-testops/ui-reference/fidelity'));
const hash=(/** @type {Uint8Array} */ b)=>'sha256:'+createHash('sha256').update(b).digest('hex');
const bytes=(/** @type {unknown} */ v)=>Buffer.from(JSON.stringify(v));
const original=Buffer.from('人员查询栏宽度参考，合成安装验证'),key=generateKeyPairSync('ed25519');
/** @type {import('../types/ui-fidelity.js').UiFidelityReference} */
const reference={id:'install-width',revision:'r1',protocol:'ui-fidelity-reference/v1',kind:'component-spec',
  sourceId:'local-reference',sourceDigest:hash(original),context:{theme:'light',scale:1,page:'synthetic-personnel-search',scenario:'directory-ready',
    render:{width:1280,height:720,dpr:1,language:'zh',state:'directory-ready',browser:'chromium-158.0.0.0',dataRevision:'personnel-fixture-v1',
      fontRevision:'system-unverified',motion:'reduce',scrollX:0,scrollY:0}},targets:[{component:'查询',actualId:'searchbox',mapping:'reviewed-exact',
        rules:[{metric:'width',expected:160,tolerance:1,severity:'major'}]}]};
const caseBytes=bytes({schemaVersion:1,kind:'TestCase',id:'tc-install-style',version:1,title:'合成查询栏',testType:'ui',priority:'high',
  covers:[{id:'ac-install',version:1}],steps:[{id:'measure',action:'检查查询框宽度'}],
  origin:{method:'manual',createdBy:{type:'human',id:'author'},createdAt:'2026-12-13T00:00:00Z'},
  review:{status:'approved',approval:{by:{type:'human',id:'case-review'},at:'2026-12-13T00:00:00Z',scope:'single'}}});
const pins={referenceDigest:digestUiFidelityReference(reference,original),caseFileDigest:hash(caseBytes),targetDigest:hash(bytes('stub-target')),
  collectorDigest:hash(bytes('stub-collector')),executorDigest:hash(bytes('stub-executor')),evidencePolicyDigest:hash(bytes('stub-structured-policy'))};
const plan={version:1,caseId:'tc-install-style',caseVersion:1,...pins,mode:'normal',targetId:'synthetic-personnel-search',roleId:'synthetic-guest',
  viewport:'desktop-1280x720',pageState:'directory-ready',maxDurationMs:2000,evidence:['structured-observation'],
  stopOn:'scope-drift-or-indeterminate',assertions:[{id:'width',stepId:'measure',actualId:'searchbox',metric:'width'}]};
const planBytes=bytes(plan),input={reference,original,caseBytes,planBytes,trusted:{...pins,planDigest:hash(planBytes)},
  referenceReviewer:'reference-reviewer',referenceKey:key.publicKey,referenceSignature:sign(null,
    uiFidelityReviewBytes(pins.referenceDigest,'reference-reviewer'),key.privateKey).toString('base64')};
const out=preflightFormalUi(input);
assert.equal(out.executionAuthorized,false);assert.equal(out.evidenceAuthorized,false);assert.equal(out.formalGate,'not-run');assert.equal(out.nativeRunId,null);
assert.throws(()=>preflightFormalUi({...input,original:Buffer.from('changed')}));
const extras=bytes({...plan,evidence:[...plan.evidence,'screenshot']});
assert.throws(()=>preflightFormalUi({...input,planBytes:extras,trusted:{...input.trusted,planDigest:hash(extras)}}));
process.stdout.write(JSON.stringify({source:'installed-formal-ui-preflight',state:out.state,negativeChecks:2,formalGate:out.formalGate,nativeRunId:null})+'\n');
