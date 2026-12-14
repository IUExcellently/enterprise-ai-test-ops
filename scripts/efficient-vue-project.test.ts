import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {expect,it} from 'vitest';
import {withFixedDocument} from '../src/adapters/playwright/synthetic-fixed-document.js';
import {runEfficientWeb} from '../src/adapters/browser-worker/efficient-web.js';
import {compileEfficientWeb,verifyEfficientWebSources} from '../src/core/generation/efficient-web.js';

const sha=(bytes:Uint8Array)=>'sha256:'+createHash('sha256').update(bytes).digest('hex');
const pin='sha256:c2e4b888ecbb12c7b24fd5e8bf65483ceaab73c37b79402f7968023977ed3e81';
const file=process.env.TESTOPS_PINNED_VUE_GLOBAL;
const testId=(name:string)=>({by:'testid' as const,name});
const project=`
  const {createApp,h,ref}=Vue;
  const MethodChooser={emits:['changed'],setup(_, {emit}) {
    return ()=>h('select',{'data-testid':'method','aria-label':'参加方式',onChange:e=>emit('changed',e.target.value)},[
      h('option','远程'),h('option','到场')
    ]);
  }};
  createApp({setup() {
    const method=ref('远程'),seat=ref('');
    const changed=value=>{method.value=value;seat.value='';};
    return ()=>h('main',[
      h(MethodChooser,{onChanged:changed}),
      h('input',{'data-testid':'seat','aria-label':'座位号',hidden:method.value!=='到场',
        value:seat.value,onInput:e=>{seat.value=e.target.value;}}),
      h('output',{'data-testid':'summary'},method.value==='到场'?'已选择到场':'已选择远程')
    ]);
  }}).mount('#app');
`;

it.runIf(process.platform==='darwin'&&typeof file==='string')(
  '固定版本真实 Vue 3：组件事件驱动动态表单，预编译批次零模型',async()=>{
  const runtime=await readFile(file!);
  if(sha(runtime)!==pin||/<\/script/iu.test(runtime.toString('utf8')))throw Error('Vue 供测构建摘要不匹配');
  const prd=Buffer.from('- AC-01 到场才显示座位号，填写可见；切回远程隐藏并清空。\n');
  const doc=Buffer.concat([Buffer.from('<!doctype html><meta charset="utf-8"><div id="app"></div><script>'),
    runtime,Buffer.from('</script><script>'+project+'</script>')]);
  const cite={source:'PRD',ref:'AC-01',digest:sha(prd)};
  const plan={version:1,caseId:'tc-vue-dynamic-registration',steps:[
    {op:'expect-visible',target:testId('seat'),expected:false,...cite},
    {op:'select',target:testId('method'),value:'到场'},
    {op:'expect-visible',target:testId('seat'),expected:true,...cite},
    {op:'fill',target:testId('seat'),value:'A12'},
    {op:'expect-value',target:testId('seat'),expected:'A12',...cite},
    {op:'select',target:testId('method'),value:'远程'},
    {op:'expect-visible',target:testId('seat'),expected:false,...cite},
    {op:'select',target:testId('method'),value:'到场'},
    {op:'expect-value',target:testId('seat'),expected:'',...cite},
  ]};
  const compiled=compileEfficientWeb(plan);
  expect(verifyEfficientWebSources(plan,[{source:'PRD',bytes:prd}])).toMatchObject({matchedDocuments:1});
  const result=await withFixedDocument(doc,AbortSignal.timeout(10000),async(page,browser,viewport,guard)=>{
    const start=performance.now();
    const outcome=await runEfficientWeb(page,plan,compiled.planDigest,AbortSignal.timeout(5000),guard);
    return {outcome,browser,viewport,ms:performance.now()-start};
  });
  expect(result.outcome).toMatchObject({status:'Passed',completed:9,modelCalls:0,formalReady:false,nativeRun:null,evidenceCount:0});
  expect(result.outcome.observed).toEqual([true,true,true,true,true]);
  console.log(JSON.stringify({kind:'engineering-only',framework:'vue-3.5.46',runtimeDigest:pin,...result}));
},15000);
