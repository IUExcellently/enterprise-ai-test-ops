// @ts-check
import { expect, loginAs, test } from './support/fixtures.mjs';

test('经理可以停用并重新启用用户', { tag: '@tc-status-001' }, async ({ page }) => {
  await loginAs(page, 'manager');
  await page.getByLabel('查询').fill('fiona');
  await page.getByRole('button', { name: '查询' }).click();
  const row = page.getByTestId('user-row').filter({ hasText: 'Fiona Clark' });
  await expect(row.getByTestId('user-status')).toHaveText('启用');

  await row.getByRole('button', { name: '停用 Fiona Clark' }).click();
  await expect(row.getByTestId('user-status')).toHaveText('停用');
  await row.getByRole('button', { name: '启用 Fiona Clark' }).click();
  await expect(row.getByTestId('user-status')).toHaveText('启用');
  // 当前登录账号不能修改自己的状态
  await page.getByLabel('查询').fill('bob.manager');
  await page.getByRole('button', { name: '查询' }).click();
  await expect(page.getByTestId('user-row')).toHaveCount(1);
  await expect(page.getByTestId('user-row').getByRole('button')).toHaveCount(0);
});
