import {createHash} from 'node:crypto';
import {expect,it} from 'vitest';
import {compileEfficientWeb} from '../generation/efficient-web.js';
import {prepareEfficientUi,compareEfficientUi} from './efficient-web-ui.js';

const viewport={width:1280,height:720,dpr:1};
const target={by:'testid',name:'submit'};
const reference={ref:'UI1',target,viewport,metric:'width',expected:120,tolerance:1};
function fixture(changes:Record<string,unknown>={},step:Record<string,unknown>={}){
  const ued=Buffer.from(JSON.stringify({...reference,...changes}));
  const digest='sha256:'+createHash('sha256').update(ued).digest('hex');
  const plan={version:1,caseId:'checkout',steps:[{op:'navigate',path:'/checkout'},
    {op:'expect-visible',expected:true,source:'UED',target,ref:'UI1',digest,...step}]};
  const binding={planDigest:compileEfficientWeb(plan).planDigest,step:2};
  return [plan,ued,binding] as const;
}
it('几何与样式按独立设计值比对，不能产生正式放行',()=>{
  for(const metric of ['width','height','padding-left','padding-right','font-size']){
    const args=fixture({metric});
    const {bindingDigest}=prepareEfficientUi(...args);
    const compare=(actual:number|null)=>compareEfficientUi(...args,{bindingDigest,viewport,actual});
    expect(compare(121)).toMatchObject({status:'match',formalGate:'not-run',executionAuthorized:false,evidenceAuthorized:false,nativeRunId:null});
    expect(compare(118)).toMatchObject({status:'mismatch',delta:-2});
    expect(compare(null).status).toBe('indeterminate');
    expect(compareEfficientUi(...args,{bindingDigest,viewport:{...viewport,dpr:2},actual:120}).status).toBe('indeterminate');
  }
});
it('拒绝错绑、越界指标和超范围附件',()=>{
  const args=fixture();
  const [plan,ued,binding]=args;
  const {bindingDigest}=prepareEfficientUi(...args);
  for(const ref of [{ref:'UI2'},{target:{...target,name:'cancel'}},{metric:'css'},{tolerance:5},{expected:-1},{image:'x'}]){
    expect(()=>prepareEfficientUi(...fixture(ref))).toThrow();
  }
  for(const step of [{source:'PRD'},{expected:false}])expect(()=>prepareEfficientUi(...fixture({},step))).toThrow();
  expect(()=>prepareEfficientUi(plan,Buffer.concat([ued,Buffer.from(' ')]),binding)).toThrow();
  expect(()=>prepareEfficientUi(plan,ued,{...binding,step:1})).toThrow();
  expect(()=>prepareEfficientUi({...plan,caseId:'other'},ued,binding)).toThrow();
  for(const changes of [{actual:NaN},{actual:'120px'},{bindingDigest:'old'},{image:'x'}]){
    expect(()=>compareEfficientUi(...args,{bindingDigest,viewport,actual:120,...changes})).toThrow();
  }
});
