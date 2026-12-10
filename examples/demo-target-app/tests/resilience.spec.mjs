// @ts-check
import { expect, loginAs, test } from './support/fixtures.mjs';

test('列表接口失败时显示错误提示，重试后恢复', { tag: '@tc-ui-001' }, async ({ page }) => {
  let failed = 0;
  await page.route('**/api/users?*', async (route) => {
    if (failed === 0) {
      failed += 1;
      await route.fulfill({ status: 503, json: { error: 'unavailable', message: '服务暂时不可用' } });
    } else {
      await route.continue();
    }
  });
  await loginAs(page, 'admin');
  await expect(page.getByRole('alert').filter({ hasText: '用户列表加载失败' })).toContainText('服务暂时不可用');
  await page.getByRole('button', { name: '重试' }).click();
  await expect(page.getByTestId('user-row')).toHaveCount(5);
  expect(failed).toBe(1);
});

test('用户输入的标记按文本显示，不被执行', { tag: '@tc-sec-001' }, async ({ page }) => {
  const payload = '<img src=x onerror="window.__xss=1">';
  await loginAs(page, 'admin');
  const res = await page.request.post('/api/users', { data: { name: payload, email: 'xss.case@demo.test', role: 'viewer' } });
  expect(res.status()).toBe(201);
  await page.getByLabel('查询').fill('xss.case');
  await page.getByRole('button', { name: '查询' }).click();
  await expect(page.getByTestId('user-name')).toHaveText([payload]);
  await expect(page.locator('table img')).toHaveCount(0);
  expect(await page.evaluate(() => /** @type {Record<string, unknown>} */ (/** @type {unknown} */ (globalThis)).__xss)).toBeUndefined();
});
