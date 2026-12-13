import {describe,expect,it} from 'vitest';
import {digestTableBytes as hash} from '../table-intake/review.js';
import {comparePinnedUiResource as compare,resourceManifestDigest as seal} from './resource-match.js';

const a=Buffer.from('synthetic-a'),b=Buffer.from('synthetic-b');
const pin=(buf:Buffer,record:string)=>({slot:{elementId:'save',stateId:'idle',variantId:'desktop',resourceRole:'icon' as const},bytesDigest:hash(buf),sourceRecordDigest:hash(Buffer.from(record))});
function setup(actual:Buffer){
  const reference=pin(a,'design'),observed=pin(actual,'inventory');
  return {reference,observed,manifestDigest:seal(reference,observed)};
}
describe('仅比较已钉扎的来源字节，不把匹配当作渲染通过',()=>{
  it('区分一致、不同；保留来源及无正式门禁标记',()=>{
    expect(compare(a,a,setup(a))).toMatchObject({status:'identical-bytes',formalGate:false,observedRecord:hash(Buffer.from('inventory'))});
    expect(compare(a,b,setup(b)).status).toBe('different-bytes');
  });
  it('缺失、超额、字节被替换均不可判定',()=>{
    expect(compare(a,null,setup(a)).reason).toBe('resource-unavailable');
    expect(compare(a,Buffer.alloc(4194305),setup(a)).reason).toBe('resource-over-budget');
    expect(compare(a,b,setup(a)).reason).toBe('source-bytes-not-verified');
  });
  it('拒绝来源被替换或已核验资源错配到不同状态',()=>{
    const s=setup(a);s.observed.slot.stateId='active';
    expect(compare(a,a,s).reason).toBe('manifest-not-verified');
    s.manifestDigest=seal(s.reference,s.observed);
    expect(compare(a,a,s).reason).toBe('slot-not-comparable');
  });
});
