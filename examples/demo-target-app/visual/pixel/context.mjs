// @ts-check
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { release } from 'node:os';
const require = createRequire(import.meta.url);
/** @type {unknown} */
const installed = JSON.parse(readFileSync(require.resolve('@playwright/test/package.json'), 'utf8'));
if (!installed || typeof installed!=='object' || !('version' in installed) || typeof installed.version!=='string') throw new Error('不能读取本机 Playwright 版本');
const driverVersion=installed.version;
export const profiles = [
  { name:'chromium-desktop', viewport:{ width:1440, height:900 } },
  { name:'chromium-narrow', viewport:{ width:390, height:844 } },
];
export const key = 'save-label';
export const revision = 1;
/** @param {Uint8Array} data */
export const hash = (data) => 'sha256:'+createHash('sha256').update(data).digest('hex');
const root = new URL('./site/', import.meta.url);
export const fixtureDigest = hash(Buffer.from(['index.html','pixel.css'].map(name=>hash(readFileSync(new URL(name,root)))).join('\n')));
/** @param {string|undefined} raw */
export function demoOrigin(raw) {
  if (!raw) throw new Error('需要显式提供已启动的本机像素样例 URL');
  const parsed = new URL(raw);
  if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1' || parsed.username || parsed.password || parsed.pathname !== '/' || parsed.search || parsed.hash) throw new Error('仅接受 http://127.0.0.1:端口 的本机根地址');
  return parsed.origin;
}
/** 只允许同源请求；本静态样例不使用脚本、凭证、外部字体或第三方资源。
 * @param {import('@playwright/test').Page} page @param {string} origin */
export async function restrictDemo(page,origin) {
  await page.context().route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort('blockedbyclient'));
}
/** @param {import('@playwright/test').Page} page @param {string} url */
export async function openFixture(page,url) {
  const response=await page.goto(url);
  if (!response || response.status()!==200 || (await response.headerValue('x-testops-pixel-fixture'))!==fixtureDigest) throw new Error('当前回环地址不是此版本的像素对照服务');
}
/** @param {import('@playwright/test').Page} page @param {import('@playwright/test').Browser} browser @param {string} project */
export async function environmentFor(page,browser,project) {
  const vp=page.viewportSize(); if (!vp) throw new Error('缺少固定视口');
  const dpr=await page.evaluate(()=> /** @type {{ devicePixelRatio:number }} */ (/** @type {unknown} */(globalThis)).devicePixelRatio);
  return { browser:browser.browserType().name(), browserVersion:browser.version(), driverVersion, os:process.platform, osRelease:release(), arch:process.arch, project,
    viewportWidth:vp.width, viewportHeight:vp.height, dpr, glyphSet:'local-vector-save-v1', fixtureDigest, region:'save-button', colorScheme:'light' };
}
