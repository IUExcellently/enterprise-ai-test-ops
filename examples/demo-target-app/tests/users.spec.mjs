// @ts-check
import { apiLogin, expect, loginAs, readJson, test } from './support/fixtures.mjs';

test('用户列表分页：每页 5 条，第 2 页从第 6 个用户开始且与第 1 页不重叠', { tag: '@tc-users-001' }, async ({ page }) => {
  await loginAs(page, 'admin');
  const names = page.getByTestId('user-name');
  await expect(page.getByTestId('total')).toHaveText('共 23 条');
  await expect(page.getByTestId('page-info')).toHaveText('第 1 / 5 页');
  await expect(names).toHaveCount(5);
  const first = await names.allTextContents();

  await page.getByRole('button', { name: '下一页' }).click();
  await expect(page.getByTestId('page-info')).toHaveText('第 2 / 5 页');
  await expect(names).toHaveCount(5);
  await expect(names.first()).toHaveText('Fiona Clark');
  const second = await names.allTextContents();
  expect(second.filter((n) => first.includes(n)), '两页之间不应有重复用户').toEqual([]);
});

test('查询忽略大小写和首尾空白', { tag: '@tc-users-002' }, async ({ page }) => {
  await loginAs(page, 'viewer');
  await page.getByLabel('查询').fill('  FIONA ');
  await page.getByRole('button', { name: '查询' }).click();
  await expect(page.getByTestId('user-name')).toHaveText(['Fiona Clark']);
  await expect(page.getByTestId('total')).toHaveText('共 1 条');
});

test('管理员新建用户后可在列表中查到', { tag: '@tc-users-003' }, async ({ page }) => {
  await loginAs(page, 'admin');
  await page.getByRole('link', { name: '新建用户' }).click();
  await page.getByLabel('姓名').fill('Grace Hopper');
  await page.getByLabel('邮箱').fill('grace.hopper@demo.test');
  await page.getByLabel('角色').selectOption('manager');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByRole('status')).toContainText('已创建用户：Grace Hopper');
  await expect(page.getByRole('heading', { name: '用户管理' })).toBeVisible();
  await page.getByLabel('查询').fill('grace.hopper');
  await page.getByRole('button', { name: '查询' }).click();
  await expect(page.getByTestId('user-name')).toHaveText(['Grace Hopper']);
});

test('新建用户接口拒绝格式不合法的邮箱', { tag: '@tc-users-004' }, async ({ request }) => {
  await apiLogin(request, 'admin');
  for (const email of ['user@example', 'no-at-sign.demo.test', 'a b@demo.test']) {
    const res = await request.post('/api/users', { data: { name: 'Bad Email', email, role: 'viewer' } });
    expect(res.status(), `邮箱 ${email}`).toBe(400);
    expect((/** @type {{ errors?: Record<string, string> }} */ (await readJson(res))).errors?.email, `邮箱 ${email}`).toBe('邮箱格式不正确');
  }
  const list = await request.get('/api/users');
  expect((/** @type {{ total: number }} */ (await readJson(list))).total).toBe(23);
});

test('新建用户表单：校验提示在修正后消失', { tag: '@tc-users-005' }, async ({ page }) => {
  await loginAs(page, 'admin');
  await page.getByRole('link', { name: '新建用户' }).click();
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.getByTestId('name-error')).toHaveText('请输入姓名');
  await expect(page.getByTestId('email-error')).toHaveText('邮箱格式不正确');
  await expect(page.getByTestId('role-error')).toHaveText('请选择角色');

  await page.getByLabel('姓名').fill('Form Check');
  await page.getByLabel('邮箱').fill('bad-email');
  await page.getByLabel('角色').selectOption('viewer');
  await expect(page.getByTestId('name-error')).toHaveText('');
  await expect(page.getByTestId('role-error')).toHaveText('');
  await expect(page.getByTestId('email-error')).toHaveText('邮箱格式不正确');

  await page.getByLabel('邮箱').fill('form.check@demo.test');
  await expect(page.getByTestId('email-error')).toHaveText('');
  await expect(page.getByLabel('邮箱')).not.toHaveAttribute('aria-invalid', 'true');
});
