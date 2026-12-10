import { setTimeout as delay } from 'node:timers/promises';
import type { measureHorizontalOverflow as Measure, measureSingleLineClipping as LeafMeasure, SingleLineClipping as Result } from '../../../types/playwright-ui-layout.js';

interface RootNode {
  isConnected: boolean;
  clientWidth: number;
  scrollWidth: number;
  ownerDocument: {
    compatMode: string;
    readyState: string;
    scrollingElement: unknown;
    body: unknown;
    defaultView: {
      top: unknown;
      visualViewport: { scale: number } | null;
      getComputedStyle(element: unknown): { overflowX: string };
    } | null;
  };
}

// 仅检查顶层标准模式文档；局部滚动容器不会单凭其自身内容宽度触发。
function sample(element: unknown): [number, number] | null {
  const root = element as RootNode;
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  if (!root.isConnected || doc.compatMode !== 'CSS1Compat' || doc.readyState === 'loading' || doc.scrollingElement !== root ||
      !win || win.top !== win || win.visualViewport?.scale !== 1 || !doc.body) return null;
  const x = win.getComputedStyle(root).overflowX;
  const bodyX = win.getComputedStyle(doc.body).overflowX;
  if ([x, ...(x === 'visible' ? [bodyX] : [])].some((v) => v === 'clip' || v === 'hidden')) return null;
  const w = root.clientWidth;
  const s = root.scrollWidth;
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(s) || w < 1 || s < w) return null;
  return [w, s];
}

/** 只有同一文档两次宽度完全一致才判定；不读取业务文本、不滚动、不修改页面。 */
export const measureHorizontalOverflow: typeof Measure = async (page, timeoutMs = 1000) => {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10_000) {
    throw new RangeError('timeoutMs 必须是 100 到 10000 之间的整数');
  }
  const deadline = performance.now() + timeoutMs;
  const remaining = () => Math.max(1, Math.ceil(deadline - performance.now()));
  const inspect = async (): Promise<Awaited<ReturnType<typeof Measure>>> => {
    const root = await page.locator(':root').elementHandle({ timeout: remaining() });
    if (!root) return { status: 'inconclusive' };
    try {
      const first = await root.evaluate(sample);
      if (!first || remaining() <= 40) return { status: 'inconclusive' };
      await delay(40);
      const next = await root.evaluate(sample);
      if (!next || performance.now() >= deadline || next[0] !== first[0] || next[1] !== first[1]) return { status: 'inconclusive' };
      return { status: next[1] > next[0] ? 'overflow' : 'no-overflow', viewportWidth: next[0], scrollWidth: next[1] };
    } finally { await root.dispose(); }
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([inspect(), new Promise<{ status: 'inconclusive' }>((resolve) => {
      timer = setTimeout(() => resolve({ status: 'inconclusive' }), timeoutMs);
    })]);
  } catch { return { status: 'inconclusive' }; }
  finally { clearTimeout(timer); }
};

interface TextLeaf {
  ownerDocument: {
    compatMode: string;
    fonts?: {status: string};
    defaultView: {top: unknown; getComputedStyle(el: unknown, pseudo?: string): Record<string, string>} | null;
  };
  localName: string; isConnected: boolean; childNodes: ArrayLike<{nodeType: number; length?: number}>;
  clientWidth: number; scrollWidth: number; clientHeight: number;
  getRootNode(): unknown;
  checkVisibility?(options: {opacityProperty: boolean; visibilityProperty: boolean; contentVisibilityAuto: boolean}): boolean;
}

function sampleLeaf(input: unknown): [number, number, 'clip' | 'ellipsis'] | null {
  const el = input as TextLeaf;
  const doc = el.ownerDocument;
  const win = doc.defaultView;
  if (!el.isConnected || !win || win.top !== win || el.getRootNode() !== doc || doc.compatMode !== 'CSS1Compat' ||
      doc.fonts?.status !== 'loaded' || !el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true, contentVisibilityAuto: true })) return null;
  if (!['span', 'div', 'p', 'label', 'td', 'th'].includes(el.localName) || el.childNodes.length !== 1 ||
      el.childNodes[0]?.nodeType !== 3 || !el.childNodes[0]?.length) return null;
  const s = win.getComputedStyle(el);
  const mode = s.textOverflow;
  if (!['block', 'inline-block', 'table-cell'].includes(s.display ?? '') || s.whiteSpace !== 'nowrap' ||
      s.direction !== 'ltr' || s.writingMode !== 'horizontal-tb' || s.textIndent !== '0px' ||
      !['clip', 'hidden'].includes(s.overflowX ?? '') || (mode !== 'clip' && mode !== 'ellipsis') ||
      ['::before', '::after'].some(p => !['none', 'normal'].includes(win.getComputedStyle(el, p).content ?? ''))) return null;
  if (el.clientHeight < 1 || el.clientWidth < 1 || el.scrollWidth < el.clientWidth) return null;
  return [el.clientWidth, el.scrollWidth, mode];
}

export const measureSingleLineClipping: typeof LeafMeasure = async (locator, timeoutMs = 1000) => {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 100 || timeoutMs > 10_000) throw new RangeError('timeoutMs 必须是 100 到 10000 之间的整数');
  const inspect = async (): Promise<Result> => {
    const el = await locator.elementHandle({ timeout: timeoutMs });
    if (!el) return { status: 'inconclusive' };
    try {
      const first = await el.evaluate(sampleLeaf);
      if (!first) return { status: 'inconclusive' };
      await delay(40);
      const second = await el.evaluate(sampleLeaf);
      if (!second || first.some((v, i) => v !== second[i])) return { status: 'inconclusive' };
      return { status: second[1] > second[0] ? 'clipped' : 'fits', clientWidth: second[0], scrollWidth: second[1], mode: second[2] };
    } finally { await el.dispose(); }
  };
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([inspect(), new Promise<Result>((resolve) => {
      timer = setTimeout(() => resolve({status: 'inconclusive'}), timeoutMs);
    })]);
  } catch { return {status: 'inconclusive'}; } finally { clearTimeout(timer); }
};
