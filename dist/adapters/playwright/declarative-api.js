import { basename, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { reviewApiPlan } from '../../core/generation/api-plan.js';
import { executeApiPlan } from '../http-api/index.js';
/** 校验原始字节后才允许发送请求；不接收调用方构造的执行结果。 */
export async function executeApprovedApiPlan(bytes, approvedSHA256) {
    const review = reviewApiPlan(bytes);
    if (review.sha256 !== approvedSHA256)
        throw new Error('计划摘要与审核值不同');
    return executeApiPlan(review);
}
export function makeDeclarativeApiTemplates(options) {
    const { adapterPath, caseId, approvedSHA256 } = options;
    if (!isAbsolute(adapterPath) || basename(adapterPath) !== 'declarative-api.js' ||
        !/^tc-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(caseId) || !/^[a-f0-9]{64}$/.test(approvedSHA256)) {
        throw new Error('声明式 API 适配参数无效');
    }
    const config = "export default {testDir:'.',testMatch:'declarative-api.spec.mjs',workers:1,retries:0,repeatEach:1,projects:[{name:'declarative-api'}]};\n";
    const wrapper = [
        "import { test, expect } from '@playwright/test';",
        "import { readFileSync, writeFileSync } from 'node:fs';",
        'import { executeApprovedApiPlan } from ' + JSON.stringify(pathToFileURL(adapterPath).href) + ';',
        "test('声明式 API 功能断言',{tag:" + JSON.stringify('@' + caseId) + "},async ({},info)=>{",
        "  const bytes=readFileSync(new URL('./approved-plan.json',import.meta.url));",
        '  const result=await executeApprovedApiPlan(bytes,' + JSON.stringify(approvedSHA256) + ');',
        "  const path=info.outputPath('declarative-api-observations.json');",
        "  writeFileSync(path,JSON.stringify(result)+'\\n',{flag:'wx',mode:0o600});",
        "  await info.attach('declarative-api-observations',{path,contentType:'application/json'});",
        "  for(const step of result.steps){",
        "    if(step.status==='not-run') break;",
        "    await test.step('功能步骤 '+(step.index+1),async()=>{",
        "      if(step.status==='error') throw new Error('未完成：'+step.reason);",
        "      expect(step.status,'功能断言应通过').toBe('passed');",
        "    });",
        "  }",
        "  expect(result.outcome).toBe('passed');",
        "});", ''
    ].join('\n');
    return { wrapper, config };
}
