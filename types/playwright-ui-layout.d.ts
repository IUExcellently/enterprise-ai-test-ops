import type { Page } from '@playwright/test';

/** 整页布局视口，不诊断局部裁剪；宽度单位为整数 CSS 像素。 */
export type HorizontalOverflow =
  | { status: 'overflow' | 'no-overflow'; viewportWidth: number; scrollWidth: number }
  | { status: 'inconclusive' };

export declare function measureHorizontalOverflow(page: Page, timeoutMs?: number): Promise<HorizontalOverflow>;
