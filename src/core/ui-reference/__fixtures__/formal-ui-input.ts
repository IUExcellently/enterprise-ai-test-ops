import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {digestUiFidelityReference,uiFidelityReviewBytes,type UiFidelityReference} from '../fidelity.js';
import type {FormalUiPins} from '../formal-preflight.js';

const bytes=(v:unknown)=>Buffer.from(JSON.stringify(v));
const sha=(v:Uint8Array)=>'sha256:'+createHash('sha256').update(v).digest('hex');
export function formalUiTestSample(){
  const original=Buffer.from('合成人员页输入栏宽160'),caseBytes=bytes({schemaVersion:1,kind:'TestCase',id:'tc-personnel-style',
    version:1,title:'输入栏宽度',testType:'ui',priority:'high',covers:[{id:'ac-directory',version:1}],
    steps:[{id:'measure',action:'测量唯一搜索框'}],origin:{method:'manual',createdBy:{type:'human',id:'designer'},createdAt:'2026-12-13T00:00:00Z'},
    review:{status:'approved',approval:{by:{type:'human',id:'case-reviewer'},at:'2026-12-13T00:00:00Z',scope:'single'}}});
  const reference:UiFidelityReference={protocol:'ui-fidelity-reference/v1',id:'directory-width',revision:'r1',kind:'component-spec',
    sourceId:'spec-1',sourceDigest:sha(original),context:{page:'synthetic-personnel-search',theme:'light',scale:1,scenario:'directory-ready',
      render:{width:1280,height:720,dpr:1,state:'directory-ready',browser:'chromium-158.0.0.0',language:'zh',scrollX:0,scrollY:0,
        dataRevision:'personnel-fixture-v1',fontRevision:'system-unverified',motion:'reduce'}},targets:[{component:'人员查询',actualId:'searchbox',mapping:'reviewed-exact',
        rules:[{metric:'width',expected:160,tolerance:1,severity:'major'}]}]};
  const d=(v:string)=>sha(Buffer.from(v)),key=generateKeyPairSync('ed25519');
  const bound={referenceDigest:digestUiFidelityReference(reference,original),caseFileDigest:sha(caseBytes),targetDigest:d('target'),
    collectorDigest:d('collector'),executorDigest:d('executor'),evidencePolicyDigest:d('evidence')};
  const plan={version:1,caseId:'tc-personnel-style',caseVersion:1,...bound,mode:'normal',targetId:'synthetic-personnel-search',
    roleId:'synthetic-guest',viewport:'desktop-1280x720',pageState:'directory-ready',maxDurationMs:5000,
    evidence:['structured-observation'],stopOn:'scope-drift-or-indeterminate',assertions:[{id:'width',stepId:'measure',actualId:'searchbox',metric:'width'}]};
  const planBytes=bytes(plan),trusted:FormalUiPins={...bound,planDigest:sha(planBytes)};
  return {plan,entry:{trusted,planBytes,original,reference,caseBytes,referenceKey:key.publicKey,referenceReviewer:'design-review',
    referenceSignature:sign(null,uiFidelityReviewBytes(bound.referenceDigest,'design-review'),key.privateKey).toString('base64')}};
}
