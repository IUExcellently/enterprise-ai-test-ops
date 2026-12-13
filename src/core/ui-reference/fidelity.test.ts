import {createHash,generateKeyPairSync,sign} from 'node:crypto';
import {describe,expect,it} from 'vitest';
import {compareUiFidelity,digestUiFidelityReference,uiFidelityReviewBytes,type UiFidelityReference,type FidelityObservation} from './fidelity.js';

const hash=(s:Uint8Array)=>'sha256:'+createHash('sha256').update(s).digest('hex');
const {publicKey,privateKey}=generateKeyPairSync('ed25519');
function sample(){
  const original=Buffer.from('合成设计原件');
  const context={render:{width:375,height:900,dpr:2,language:'zh-CN',state:'idle',browser:'chromium',dataRevision:'r1',
    fontRevision:'font1',motion:'off',scrollX:0,scrollY:0},theme:'light',scale:1,page:'directory',scenario:'initial'};
  const ref:UiFidelityReference={protocol:'ui-fidelity-reference/v1',id:'card',revision:'r1',kind:'component-spec',
    sourceId:'static-card',sourceDigest:hash(original),context,targets:[{component:'card',actualId:'card',mapping:'reviewed-exact',rules:[
      {metric:'width',expected:100,tolerance:2,severity:'minor'},{metric:'visibility',expected:true,tolerance:0,severity:'major'}]}]};
  const o:FidelityObservation={protocol:'ui-fidelity-observation/v1',runId:'run-01jf3k8z9q4w7m2n5p6r8t0v1x',context:structuredClone(context),
    values:[{actualId:'card',metric:'width',actual:102},{actualId:'card',metric:'visibility',actual:true}]};
  function compare(referenceDigest=digestUiFidelityReference(ref,original),differentBytes=false,mode:'valid'|'draft'|'wrong-key'|'duplicate'='valid'){
    const raw=JSON.stringify(o),b=Buffer.from(mode==='duplicate'?raw.replace('"values":','"values":[],"values":'):raw),d=hash(b);
    const signature=sign(null,uiFidelityReviewBytes(referenceDigest,'review1'),privateKey).toString('base64');
    const review=mode==='draft'?{state:'draft' as const}:{state:'approved' as const,reviewer:'review1',signature};
    const pins={referenceDigest,review,runId:o.runId,evidenceId:'ev-01jf3k8z9q4w7m2n5p6r8t0v1y',evidenceDigest:d};
    return compareUiFidelity(ref,original,pins,{kind:'Evidence',type:'other',mediaType:'application/json',nature:'raw',id:pins.evidenceId,run:{id:o.runId},digest:d,size:b.length},differentBytes?Buffer.from('bad'):b,mode==='wrong-key'?generateKeyPairSync('ed25519').publicKey:publicKey);
  }
  return {ref,o,original,compare};
}
describe('只读 UI 高保真契约',()=>{
  it.each(['figma','screenshot','reviewed-page','component-spec','static-document'] as const)('绑定 %s 的原始字节且不触发正式门禁',kind=>{
    const s=sample();s.ref.kind=kind;
    expect(s.compare()).toMatchObject({status:'passed',formalGate:false,findings:[{delta:2,unit:'css-px'},{unit:'boolean'}]});
  });
  it('草案、错误独立公钥或重复 JSON 键不可通过',()=>{
    const s=sample();
    expect(s.compare(undefined,false,'draft')).toMatchObject({status:'indeterminate',referenceReview:'draft'});
    expect(s.compare(undefined,false,'wrong-key')).toMatchObject({status:'indeterminate',referenceReview:'unverified'});
    expect(s.compare(undefined,false,'duplicate')).toMatchObject({status:'indeterminate',referenceReview:'approved'});
  });
  it('同时保留已知偏差与需人验的不确定项',()=>{
    const {ref,o,compare}=sample();o.values[0]!.actual=104;
    ref.targets.push({...ref.targets[0]!,component:'uncertain',mapping:'ambiguous'});
    const r=compare();expect(r.status).toBe('failed');expect(r.findings[0]).toMatchObject({delta:4,actual:104,expected:100,tolerance:2,severity:'minor'});
    expect(r.findings[2]).toMatchObject({outcome:'indeterminate',actual:null,reviewRequired:true});
  });
  it('拒绝来源篡改、未批准的容差、证据字节篡改及同元素重复观测',()=>{
    const s=sample();expect(()=>digestUiFidelityReference(s.ref,Buffer.from('新原件'))).toThrow();
    const pin=digestUiFidelityReference(s.ref,s.original);s.ref.targets[0]!.rules[0]!.tolerance=3;
    expect(s.compare(pin).status).toBe('indeterminate');expect(s.compare(undefined,true).status).toBe('indeterminate');
    s.o.values.push(s.o.values[0]!);expect(s.compare().status).toBe('indeterminate');
  });
  it('渲染条件漂移、缺少观测或无可用映射均不判通过',()=>{
    const s=sample();s.o.context.render.dpr=1;expect(s.compare().status).toBe('indeterminate');
    s.o.context.render.dpr=2;s.o.values.pop();expect(s.compare().status).toBe('indeterminate');
    s.ref.targets[0]!.mapping='unmapped';expect(s.compare().findings.every(x=>x.reviewRequired)).toBe(true);
  });
  it('拒绝重复精确映射及非数值规则的容差',()=>{
    const s=sample(),t=s.ref.targets[0]!;s.ref.targets.push({...t,component:'another'});expect(()=>s.compare()).toThrow();
    s.ref.targets.pop();t.rules[1]!.tolerance=2;expect(()=>s.compare()).toThrow();
  });
});

