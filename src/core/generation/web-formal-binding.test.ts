import {describe,expect,it} from 'vitest';
import {makeWebFormalBinding,type WebFormalScope} from './web-formal-binding.js';
const bytes=Buffer.from(JSON.stringify({planVersion:1,fixture:'profile-v1',steps:[{op:'expect-text',role:'status',text:'Ready'}]}));
const digest='sha256:'+'0'.repeat(64),other='sha256:'+'a'.repeat(64);
const scope:WebFormalScope={target:'http://127.0.0.1:4545/form',viewports:['800x600'],caseRef:{id:'tc-form',version:1,digest},gateRef:{id:'gate-form',version:1,digest},playwrightVersion:'1.59.1',runnerDigest:digest,timeoutMs:1000,rounds:1,evidence:'failure-screenshot',actorApprovedOperations:['navigation']};
describe('正式 Web 离线绑定',()=>{
  it('范围与审核分域；不启动或授权',()=>{
    const base=makeWebFormalBinding(bytes,scope);
    expect(base.executionDigest).not.toBe('sha256:'+base.review.reviewDigest);
    expect(base).toMatchObject({executionAuthorized:false,replayProtection:'not-enforced',review:{browserStarted:false},configurations:[{id:'web-800x600'}]});
    expect(makeWebFormalBinding(bytes,scope)).toEqual(base);
    for(const change of [{target:scope.target+'2'},{viewports:['801x600']},{caseRef:{...scope.caseRef,version:2}},{gateRef:{...scope.gateRef,digest:other}},{runnerDigest:other},{playwrightVersion:'1.59.2'},{timeoutMs:1001},{rounds:2}]) {
      expect(makeWebFormalBinding(bytes,{...scope,...change}).executionDigest).not.toBe(base.executionDigest);
    }
    expect(makeWebFormalBinding(Buffer.concat([bytes,Buffer.from(' ')]),scope).executionDigest).not.toBe(base.executionDigest);
  });
  it('对未声明操作、超额授权、越界参数及伪造来源拒绝绑定',()=>{
    for(const change of [{actorApprovedOperations:[]},{actorApprovedOperations:['navigation','navigation']},{actorApprovedOperations:['navigation','submit-synthetic']},{evidence:'summary'},{caseRef:scope.gateRef},{gateRef:{...scope.gateRef,digest:'bad'}},{rounds:4},{timeoutMs:Infinity},{target:'http://localhost:4545/form'},{target:'https://example.com'},{viewports:['1x1']},{extra:true}]) {
      expect(()=>makeWebFormalBinding(bytes,{...scope,...change} as WebFormalScope)).toThrow();
    }
    const write=Buffer.from(JSON.stringify({planVersion:1,fixture:'profile-v1',steps:[{op:'fill',role:'textbox',length:2},{op:'click',role:'button'},{op:'expect-text',role:'status',text:'Saved'}]}));
    expect(()=>makeWebFormalBinding(write,scope)).toThrow();
    expect(makeWebFormalBinding(write,{...scope,actorApprovedOperations:['submit-synthetic','navigation','fill-synthetic']}).sideEffects).toEqual({navigation:'unknown',fill:true,submit:true});
  });
});
