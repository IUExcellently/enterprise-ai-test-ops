// @ts-check
import { expect, loginAs, test } from './support/fixtures.mjs';

// 视口模拟，不是真机测试
test.use({ viewport: { width: 390, height: 844 } });

test('窄屏下导航折叠、列表以卡片展示且没有横向滚动', { tag: '@tc-resp-001' }, async ({ page }) => {
  await loginAs(page, 'admin');
  await expect(page.getByTestId('user-row')).toHaveCount(5);
  const menu = page.getByRole('button', { name: '菜单' });
  await expect(menu).toBeVisible();
  await expect(page.getByRole('link', { name: '用户管理' })).toBeHidden();
  await menu.click();
  await expect(page.getByRole('link', { name: '用户管理' })).toBeVisible();

  await expect(page.getByRole('columnheader', { name: '邮箱' })).toBeHidden();
  // 回调在浏览器中执行；项目类型检查不含 DOM 类型，这里只声明用到的两个属性
  const overflow = await page.evaluate(() => {
    const g = /** @type {{ document: { documentElement: { scrollWidth: number } }, innerWidth: number }} */ (/** @type {unknown} */ (globalThis));
    return g.document.documentElement.scrollWidth - g.innerWidth;
  });
  expect(overflow, '页面宽度超出视口的像素').toBeLessThanOrEqual(0);
});
