import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, type Page } from '@playwright/test';
import { expect, it, vi } from 'vitest';
import { measureHorizontalOverflow } from './ui-layout.js';

it('采样宽度变化不算通过，句柄得到释放', async () => {
  const dispose = vi.fn();
  const evaluate = vi.fn().mockResolvedValueOnce([375, 375]).mockResolvedValueOnce([375, 400]);
  const page = { locator: () => ({ elementHandle: () => Promise.resolve({ evaluate, dispose }) }) } as unknown as Page;
  expect(await measureHorizontalOverflow(page)).toEqual({ status: 'inconclusive' });
  expect(dispose).toHaveBeenCalledOnce();
});

it('驱动未返回时在时限内结束，不把超时当作通过', async () => {
  const page = { locator: () => ({ elementHandle: () => new Promise(() => {}) }) } as unknown as Page;
  expect(await measureHorizontalOverflow(page, 100)).toEqual({ status: 'inconclusive' });
  await expect(measureHorizontalOverflow(page, 0)).rejects.toThrow(RangeError);
});

it.skipIf(process.env.TESTOPS_LAYOUT_BROWSER !== '1')('双视口验证局部滚动、整页溢出、恢复和不可判定，并保存证据', async () => {
  const { measureHorizontalOverflow: probe } = await import('ai-testops/playwright/ui-layout');
  const dir = await mkdtemp(join(tmpdir(), 'testops-layout-'));
  console.info('合成证据目录：', dir);
  const browser = await chromium.launch();
  try {
    for (const width of [375, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 760 } });
      for (const [state, markup, status] of [
        ['normal', '<div style="overflow:auto"><div style="width:1800px">合成宽表</div></div>', 'no-overflow'],
        ['fault', '<div style="width:1800px;background:coral">合成溢出</div>', 'overflow'],
        ['recovery', '<div style="max-width:100%">合成恢复</div>', 'no-overflow'],
        ['unknown', '<style>html{overflow-x:clip}</style><div>裁剪</div>', 'inconclusive'],
      ] as const) {
        await page.setContent('<!doctype html><meta charset=utf-8>' + markup);
        const result = await probe(page);
        const base = join(dir, width + '-' + state);
        await page.screenshot({ path: base + '.png' });
        await writeFile(base + '.json', JSON.stringify({ width, state, result }));
        expect(result.status).toBe(status);
        if (result.status !== 'inconclusive') expect(result.viewportWidth).toBe(width);
      }
      await page.close();
    }
  } finally { await browser.close(); }
}, 30000);

it.skipIf(process.env.TESTOPS_LAYOUT_BROWSER !== '1')('公开入口单行文本：正常、两种裁剪、恢复和不可判定', async () => {
  const { measureSingleLineClipping } = await import('ai-testops/playwright/ui-layout');
  const dir = await mkdtemp(join(tmpdir(), 'testops-single-line-'));
  const browser = await chromium.launch();
  try {
    for (const width of [375, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 760 } });
      for (const [state, css, html, status] of [
        ['normal', 'width:300px', 'Synthetic menu label', 'fits'],
        ['fault-ellipsis', 'width:32px;text-overflow:ellipsis', 'Synthetic menu label', 'clipped'],
        ['fault-clip', 'width:32px', 'Synthetic menu label', 'clipped'],
        ['recovery', 'width:300px', 'Synthetic menu label', 'fits'],
        ['nested', 'width:32px', '<span>Synthetic menu label</span>', 'inconclusive'],
        ['hidden', 'width:300px;visibility:hidden', 'Synthetic menu label', 'inconclusive'],
      ] as const) {
        await page.setContent('<!doctype html><div id="leaf" style="font:20px monospace;white-space:nowrap;overflow:hidden;' + css + '">' + html + '</div>');
        const result = await measureSingleLineClipping(page.locator('#leaf'));
        const base = join(dir, width + '-' + state);
        await page.screenshot({ path: base + '.png' });
        await writeFile(base + '.json', JSON.stringify({ width, state, result }));
        expect(result.status).toBe(status);
      }
      await page.close();
    }
  } finally { await browser.close(); }
}, 30000);
