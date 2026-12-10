// @ts-check
import { defineConfig } from '@playwright/test';

// 样例限定本机 HTTP，不接受外部站点；真正的企业测试套件应独立配置自己的授权环境。
const baseURL = process.env.TESTOPS_BASE_URL ?? process.env.DEMO_BASE_URL;
if (baseURL) {
  const u = new URL(baseURL);
  if (u.protocol !== 'http:' || u.hostname !== '127.0.0.1' || u.username || u.password) throw new Error('UI 基准只允许本机示例：使用 http://127.0.0.1:端口');
}
export default defineConfig({
  testDir: './tests', workers: 1, retries: 0, forbidOnly: true, timeout: 12_000,
  use: { browserName: 'chromium', ...(baseURL ? { baseURL } : {}) },
  projects: [
    { name: 'chromium-desktop', use: { viewport: { width: 1440, height: 900 } } },
    { name: 'chromium-narrow', use: { viewport: { width: 390, height: 844 } } },
  ],
});
