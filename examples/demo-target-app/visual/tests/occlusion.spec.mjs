// @ts-check
import { expect, test } from '@playwright/test';
import { probeClickReachability } from 'ai-testops/playwright/ui-occlusion';

// 夹具仅用固定本机 URL、静态 HTML、同源 CSS 与原生对话框。既不拼接执行脚本，也不放宽 CSP。
const fixture = '/visual-probe.html';
const covered = '/visual-probe.html#footer-cover';
const save = /** @param {import('@playwright/test').Page} page */ (page) => page.getByRole('button', { name: '保存设置', exact: true });

test('当前可操作控件可达，探测不会提交', { tag: '@tc-visual-001' }, async ({ page }) => {
  await page.goto('/#/login');
  const login = page.getByRole('button', { name: '登录', exact: true });
  await expect(login).toBeVisible();
  expect(await probeClickReachability(login)).toBe('reachable');
  await page.goto(process.env.DEMO_UI_COVER === '1' ? covered : fixture);
  const result = await probeClickReachability(save(page), 750);
  await expect(page).not.toHaveURL(/[?&]action=saved/);
  expect(result, '当前业务状态要求保存按钮可达').toBe('reachable');
});

test('固定遮罩能被识别为不可点，而非隐藏或禁用', { tag: '@tc-visual-002' }, async ({ page }) => {
  await page.goto(covered);
  await expect(save(page)).toBeVisible();
  await expect(save(page)).toBeEnabled();
  expect(await probeClickReachability(save(page), 600)).toBe('occluded');
  await expect(page).not.toHaveURL(/[?&]action=saved/);
});

test('打开预期模态时检查模态内操作，关闭后检查保存按钮', { tag: '@tc-visual-003' }, async ({ page }) => {
  await page.goto(fixture);
  await page.getByRole('button', { name: '打开确认框' }).click();
  const dialog = page.getByRole('dialog');
  const close = dialog.getByRole('button', { name: '返回' });
  expect(await probeClickReachability(close)).toBe('reachable');
  await expect(dialog).toBeVisible();
  await close.click();
  await expect(dialog).toBeHidden();
  expect(await probeClickReachability(save(page))).toBe('reachable');
  await expect(page).not.toHaveURL(/[?&]action=saved/);
});
