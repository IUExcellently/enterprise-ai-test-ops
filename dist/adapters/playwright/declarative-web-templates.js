import { basename, isAbsolute } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isValidAssetId } from '../../core/assets/ids.js';
import { syntheticTarget } from '../../core/generation/target.js';
/** 产生可信模板的文本，不运行、不代替授权，也不读取用户提供的配置。 */
export function makeDeclarativeWebTemplates(input) {
    const { adapterPath, playwrightPath, target, caseId, planSha256, viewports, timeoutMs } = input;
    if (!isAbsolute(adapterPath) || basename(adapterPath) !== 'declarative-web.js' || !isAbsolute(playwrightPath) ||
        !isValidAssetId('TestCase', caseId) || !/^[a-f0-9]{64}$/u.test(planSha256) || !Number.isSafeInteger(timeoutMs) ||
        timeoutMs < 1000 || timeoutMs > 120000 || viewports.length < 1 || viewports.length > 4 ||
        new Set(viewports.map(v => v.id)).size !== viewports.length)
        throw new Error('invalid-web-template');
    const endpoint = syntheticTarget(target);
    const projects = viewports.map(({ id, width, height }) => {
        if (!Number.isInteger(width) || width < 240 || width > 1920 || !Number.isInteger(height) || height < 240 || height > 1440 ||
            id !== 'web-' + width + 'x' + height)
            throw new Error('invalid-web-project');
        return { name: id, use: { viewport: { width, height } } };
    });
    const config = 'export default ' + JSON.stringify({ testDir: '.', testMatch: 'declarative-web.spec.mjs', workers: 1, retries: 0, repeatEach: 1,
        timeout: timeoutMs, use: { browserName: 'chromium', screenshot: 'off', trace: 'off', video: 'off' }, projects }) + ';\n';
    const wrapper = [
        'import playwright from ' + JSON.stringify(pathToFileURL(playwrightPath).href) + ';',
        "import { readFileSync, writeFileSync } from 'node:fs';",
        'import { observeDeclarativeWebViewport } from ' + JSON.stringify(pathToFileURL(adapterPath).href) + ';',
        'const {test,expect}=playwright;',
        'const viewports=' + JSON.stringify(projects) + ';',
        "test('受信合成 Web 功能断言',{tag:" + JSON.stringify('@' + caseId) + "},async ({browser},info)=>{",
        '  const slot=viewports.find(v=>v.name===info.project.name);',
        "  if(!slot) throw Error('未绑定的视口');",
        "  const bytes=readFileSync(new URL('./approved-web-plan.json',import.meta.url));",
        '  const result=await observeDeclarativeWebViewport(browser,{bytes,target:' + JSON.stringify(endpoint) + ',',
        '    expectedPlanSha256:' + JSON.stringify(planSha256) + ',viewport:slot.use.viewport,',
        "    onFailure:async page=>{const path=info.outputPath('approved-web-failure.png');",
        "      await page.screenshot({path,timeout:2000,fullPage:false,animations:'disabled'});",
        "      await info.attach('approved-web-failure',{path,contentType:'image/png'});",
        '    }});',
        "  const path=info.outputPath('declarative-web-observations.json');",
        '  const receipt={...result,version:1,configuration:info.project.name,planSHA256:' + JSON.stringify(planSha256) + '};',
        "  writeFileSync(path,JSON.stringify(receipt)+'\\n',{flag:'wx',mode:0o600});",
        "  await info.attach('declarative-web-observations',{path,contentType:'application/json'});",
        "  if(result.error) throw Error('Web 观察不完整：'+result.error);",
        '  for(const step of result.steps){',
        "    if(step.status==='not-run') break;",
        "    await test.step('功能步骤 '+step.index,async()=>expect(step.status,'功能断言应通过').toBe('passed'));",
        '  }',
        "  expect(result.outcome,'完整计划应通过').toBe('passed');",
        '});', '',
    ].join('\n');
    return { config, wrapper };
}
