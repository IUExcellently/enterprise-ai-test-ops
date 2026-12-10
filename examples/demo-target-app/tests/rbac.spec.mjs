// @ts-check
import { apiLogin, expect, loginAs, readJson, test } from './support/fixtures.mjs';

test('只读角色在页面上看不到新建与状态操作', { tag: '@tc-rbac-001' }, async ({ page }) => {
  await loginAs(page, 'viewer');
  await expect(page.getByTestId('user-row')).toHaveCount(5);
  await expect(page.getByRole('link', { name: '新建用户' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^(停用|启用) / })).toHaveCount(0);
  await page.goto('/#/users/new');
  await expect(page.getByRole('heading', { name: '用户管理' })).toBeVisible();
  await expect(page.getByRole('form', { name: '新建用户' })).toHaveCount(0);
});

test('只读角色直接调用新建用户接口返回 403 且数据不变', { tag: '@tc-rbac-002' }, async ({ request }) => {
  await apiLogin(request, 'viewer');
  const res = await request.post('/api/users', { data: { name: 'Viewer Made', email: 'viewer.made@demo.test', role: 'admin' } });
  expect(res.status()).toBe(403);
  const list = await request.get('/api/users?q=viewer.made');
  expect((/** @type {{ total: number }} */ (await readJson(list))).total).toBe(0);
});
