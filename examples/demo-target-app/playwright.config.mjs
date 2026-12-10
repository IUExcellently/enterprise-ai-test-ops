// @ts-check
// 参考测试套件配置（design D6）。只在 Chromium 上执行；所有测试共享一个应用进程，
// 依靠每个测试前重置数据隔离，因此串行执行。重试关闭：基准中的不稳定必须暴露出来，而不是被重试掩盖。
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.TESTOPS_BASE_URL ?? process.env.DEMO_BASE_URL;

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 15_000,
  expect: { timeout: 3_000 },
  reporter: [['list']],
  use: {
    // 未设置时由 tests/support/fixtures.mjs 给出明确错误，配置本身不报错，以便 --list 可以离线运行
    // testops run 通过 TESTOPS_BASE_URL 传入测试环境地址；基准自检使用 DEMO_BASE_URL
    ...(baseURL ? { baseURL } : {}),
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
});
