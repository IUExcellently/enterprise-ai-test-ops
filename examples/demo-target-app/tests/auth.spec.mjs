// @ts-check
import { ACCOUNTS, expect, loginAs, test } from './support/fixtures.mjs';

test('正常登录后进入用户列表并显示当前用户', { tag: '@tc-auth-001' }, async ({ page }) => {
  await loginAs(page, 'admin');
  await expect(page.getByTestId('current-user')).toContainText('Alice Admin');
});

test('错误密码与密码大小写变体都被拒绝', { tag: '@tc-auth-002' }, async ({ page }) => {
  await page.goto('/#/login');
  await page.getByLabel('用户名').fill('admin');
  await page.getByLabel('密码').fill('not-the-password');
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByTestId('login-error')).toHaveText('用户名或密码错误');

  await page.getByLabel('密码').fill(ACCOUNTS.admin.password.toUpperCase());
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByTestId('login-error')).toHaveText('用户名或密码错误');
  await expect(page.getByRole('heading', { name: '用户管理' })).toHaveCount(0);
});

test('连续 3 次输错密码后账号锁定，正确密码也不能登录', { tag: '@tc-auth-003' }, async ({ page }) => {
  await page.goto('/#/login');
  await page.getByLabel('用户名').fill('manager');
  for (let i = 0; i < 3; i++) {
    await page.getByLabel('密码').fill(`wrong-${i}`);
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByTestId('login-error')).not.toHaveText('');
  }
  await expect(page.getByTestId('login-error')).toContainText('锁定');
  await page.getByLabel('密码').fill(ACCOUNTS.manager.password);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByTestId('login-error')).toContainText('锁定');
  await expect(page.getByRole('heading', { name: '用户管理' })).toHaveCount(0);
});

test('已停用的账号不能登录', { tag: '@tc-auth-004' }, async ({ page }) => {
  await page.goto('/#/login');
  await page.getByLabel('用户名').fill(ACCOUNTS.disabled.username);
  await page.getByLabel('密码').fill(ACCOUNTS.disabled.password);
  await page.getByRole('button', { name: '登录' }).click();
  await expect(page.getByTestId('login-error')).toHaveText('账号已停用');
  await expect(page.getByRole('heading', { name: '用户管理' })).toHaveCount(0);
});
