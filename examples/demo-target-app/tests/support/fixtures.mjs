// @ts-check
// 参考测试共用的夹具：每个测试执行前重置示例应用的数据（spec "参考测试资产与参考测试套件"）。
import { test as base, expect } from '@playwright/test';
import { ACCOUNTS } from '../../server/seed.mjs';

export { expect, ACCOUNTS };

/**
 * @typedef {import('@playwright/test').PlaywrightTestArgs & import('@playwright/test').PlaywrightTestOptions} TestArgs
 * @typedef {import('@playwright/test').PlaywrightWorkerArgs & import('@playwright/test').PlaywrightWorkerOptions} WorkerArgs
 */

/**
 * 读取接口响应的 JSON，结果按 unknown 返回，由调用方收窄。
 * @param {import('@playwright/test').APIResponse} res
 * @returns {Promise<unknown>}
 */
export async function readJson(res) {
  /** @type {unknown} */
  const value = await res.json();
  return value;
}

/** @type {import('@playwright/test').Fixtures<{ resetData: void }, {}, TestArgs, WorkerArgs>} */
const fixtures = {
  resetData: [
    async ({ request }, use) => {
      const token = process.env.DEMO_CONTROL_TOKEN;
      if (!(process.env.TESTOPS_BASE_URL ?? process.env.DEMO_BASE_URL) || !token) {
        throw new Error(
          '缺少应用地址（TESTOPS_BASE_URL 或 DEMO_BASE_URL）或 DEMO_CONTROL_TOKEN。请用 npm run verify:demo 运行参考套件，或启动示例应用后通过 testops run 执行并设置 DEMO_CONTROL_TOKEN。',
        );
      }
      const res = await request.post('/__control/reset', { headers: { 'x-demo-control-token': token } });
      if (res.status() !== 204) throw new Error(`重置示例应用数据失败，状态码 ${res.status()}`);
      await use(undefined);
    },
    { auto: true },
  ],
};

export const test = base.extend(fixtures);

/**
 * 通过页面登录，并等待进入用户列表。
 * @param {import('@playwright/test').Page} page
 * @param {keyof typeof ACCOUNTS} who
 */
export async function loginAs(page, who) {
  await page.goto('/#/login');
  await page.getByLabel('用户名').fill(ACCOUNTS[who].username);
  await page.getByLabel('密码').fill(ACCOUNTS[who].password);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByRole('heading', { name: '用户管理' })).toBeVisible();
}

/**
 * 通过接口登录（用于接口层用例），会话保存在该请求上下文中。
 * @param {import('@playwright/test').APIRequestContext} request
 * @param {keyof typeof ACCOUNTS} who
 */
export async function apiLogin(request, who) {
  const res = await request.post('/api/login', { data: ACCOUNTS[who] });
  expect(res.status(), '接口登录').toBe(200);
}
