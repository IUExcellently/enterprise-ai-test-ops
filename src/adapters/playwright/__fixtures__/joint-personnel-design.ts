import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {canonicalJson} from '../../../core/assets/index.js';
import {digestUiFidelityReference,uiFidelityReviewBytes,type UiFidelityReference} from '../../../core/ui-reference/fidelity.js';
import {type FormalUiInputs,type FormalUiPins} from '../../../core/ui-reference/formal-preflight.js';
import type {JointPersonnelMode} from '../../../core/ui-reference/personnel-scenario.js';
import {ownedPersonnelScenarioBytes} from '../personnel-joint-fixture.js';

const bytes=(v:unknown)=>Buffer.from(canonicalJson(v));
const digest=(v:Uint8Array)=>'sha256:'+createHash('sha256').update(v).digest('hex');
const viewports={desktop:[1440,900],tablet:[768,1024],mobile:[390,844]} as const;
// 独立合成组件规范：不读取目标样式，也不拿实测值填参考。
const widths={desktop:[240,360],tablet:[208,320],mobile:[176,280]} as const;
const metrics=['width','height','padding-left','padding-right','font-size'] as const;
export function buildJointPersonnelDesign(viewport:keyof typeof viewports,browserVersion:string){
  if(!Object.hasOwn(viewports,viewport)||!/^\d+(?:\.\d+){3}$/u.test(browserVersion))throw Error('invalid-joint-ui-context');
  const [width,height]=viewports[viewport], [sw,lw]=widths[viewport];
  const spec={revision:'joint-ui-spec-r1',viewport,searchbox:[sw,40,10,14,16],results:[lw,112,24,16,15],metrics};
  const original=bytes(spec),stamp='2026-12-13T00:00:00Z';
  const caseBytes=bytes({schemaVersion:1,kind:'TestCase',id:'tc-joint-personnel-ui',version:1,title:'合成人员目录：数值布局',testType:'ui',
    priority:'high',covers:[{id:'ac-directory',version:1}],steps:[{id:'measure',action:'测量人员查询和结果区域'}],
    origin:{method:'manual',createdBy:{type:'human',id:'synthetic-engineering-designer'},createdAt:stamp},
    review:{status:'approved',approval:{by:{type:'human',id:'synthetic-engineering-case-reviewer'},at:stamp,scope:'single'}}});
  const reference:UiFidelityReference={protocol:'ui-fidelity-reference/v1',id:'joint-directory-'+viewport,revision:'r1',kind:'component-spec',
    sourceId:'joint-directory-reference-v1',sourceDigest:digest(original),context:{page:'synthetic-personnel-search',theme:'light',scale:1,scenario:'directory-ready',
      render:{width,height,dpr:1,state:'directory-ready',browser:'chromium-'+browserVersion,language:'zh',scrollX:0,scrollY:0,
        dataRevision:'personnel-joint-v1',fontRevision:'system-unverified',motion:'reduce'}},
    targets:(['searchbox','results'] as const).map(actualId=>({component:actualId,actualId,mapping:'reviewed-exact',
      rules:metrics.map((metric,i)=>({metric,expected:spec[actualId][i]!,tolerance:0,severity:'major'}))}))};
  const assertions=reference.targets.flatMap(t=>t.rules.map(({metric})=>({id:t.actualId+'-'+metric,stepId:'measure',actualId:t.actualId,metric})));
  const referenceDigest=digestUiFidelityReference(reference,original),caseFileDigest=digest(caseBytes),key=generateKeyPairSync('ed25519');
  const reviewer='synthetic-design-review',signature=sign(null,uiFidelityReviewBytes(referenceDigest,reviewer),key.privateKey).toString('base64');
  function inputFor(mode:JointPersonnelMode,components:Pick<FormalUiPins,'executorDigest'|'collectorDigest'|'evidencePolicyDigest'>):FormalUiInputs{
    const bound={...components,referenceDigest,caseFileDigest,targetDigest:digest(ownedPersonnelScenarioBytes(mode))};
    const planBytes=bytes({version:1,caseId:'tc-joint-personnel-ui',caseVersion:1,...bound,mode,targetId:'synthetic-personnel-search',roleId:'synthetic-guest',
      viewport,pageState:'directory-ready',maxDurationMs:25000,evidence:['structured-observation'],stopOn:'scope-drift-or-indeterminate',assertions});
    return {planBytes,trusted:{...bound,planDigest:digest(planBytes)},caseBytes,original,reference,referenceKey:key.publicKey,referenceReviewer:reviewer,referenceSignature:signature};
  }
  return {caseBytes,referenceDigest,reference,inputFor};
}
