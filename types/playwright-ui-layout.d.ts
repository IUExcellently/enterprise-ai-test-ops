import type { Locator, Page } from '@playwright/test';

/** 整页布局视口，不诊断局部裁剪；宽度单位为整数 CSS 像素。 */
export type HorizontalOverflow =
  | { status: 'overflow' | 'no-overflow'; viewportWidth: number; scrollWidth: number }
  | { status: 'inconclusive' };

export declare function measureHorizontalOverflow(page: Page, timeoutMs?: number): Promise<HorizontalOverflow>;

/** 仅验证明确选择的单行纯文本叶子自身布局；clipped 不等于产品缺陷。 */
export type SingleLineClipping =
  | { status: 'clipped' | 'fits'; clientWidth: number; scrollWidth: number; mode: 'clip' | 'ellipsis' }
  | { status: 'inconclusive' };
export declare function measureSingleLineClipping(locator: Locator, timeoutMs?: number): Promise<SingleLineClipping>;
