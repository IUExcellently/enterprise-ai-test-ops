import { resolve } from 'node:path';
import { expect, it } from 'vitest';
import { makeDeclarativeWebTemplates } from './declarative-web-templates.js';

const base={adapterPath:resolve('dist/adapters/playwright/declarative-web.js'),playwrightPath:resolve('node_modules/@playwright/test/index.js'),
  caseId:'tc-test-web',target:'http://127.0.0.1:4173/profile',planSha256:'1'.repeat(64),timeoutMs:12000,
  viewports:[{id:'web-375x900',width:375,height:900},{id:'web-1280x900',width:1280,height:900}]};
it('生成内置双视口模板，不开通默认截图、录像、Trace 或自动重试',()=>{
  const {config,wrapper}=makeDeclarativeWebTemplates(base);
  expect(config).toContain('"screenshot":"off","trace":"off","video":"off"');
  expect(config).toContain('"workers":1,"retries":0');
  expect(config).toContain('"name":"web-375x900"');
  expect(config).toContain('"name":"web-1280x900"');
  expect(wrapper).toContain("onFailure:async page");
  expect(wrapper).toContain("declarative-web-observations");
  expect(wrapper).toContain("if(result.error) throw");
  expect(wrapper).toContain(base.planSha256);
});
it('拒绝范围漂移和无效模板参数',()=>{
  for (const patch of [{target:'https://example.invalid/'},{adapterPath:'./declarative-web.js'},{timeoutMs:180000},
    {planSha256:'x'},{viewports:[{id:'web-desktop',width:1280,height:900}]},{viewports:[base.viewports[0]!,base.viewports[0]!]}]){
    expect(()=>makeDeclarativeWebTemplates({...base,...patch})).toThrow();
  }
});
