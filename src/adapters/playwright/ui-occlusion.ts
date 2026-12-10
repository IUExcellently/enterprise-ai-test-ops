// 无提交的交互可达性探测。只返回有限枚举；不读取 DOM 文本、属性或框架原始报错。
import { setTimeout as delay } from 'node:timers/promises';
import type { probeClickReachability as PublicProbe } from '../../../types/playwright-ui-occlusion.js';

export type { Reachability } from '../../../types/playwright-ui-occlusion.js';

interface ProbeElement {
  contains(other: ProbeElement): boolean;
  getRootNode(): unknown;
  getBoundingClientRect(): { x: number; y: number; width: number; height: number };
  ownerDocument: {
    documentElement: { clientWidth: number; clientHeight: number };
    defaultView: { top: unknown } | null;
    elementsFromPoint(x: number, y: number): ProbeElement[];
  };
}

// 该函数由浏览器执行，禁止引用模块闭包变量。仅在每个采样点都能同时看到上层陌生节点和下层目标时作出诊断。
function sampleForeignHits(node: unknown): number[] | null {
  const target = node as ProbeElement;
  const doc = target.ownerDocument;
  if (!doc.defaultView || doc.defaultView.top !== doc.defaultView || target.getRootNode() !== doc) return null;
  const rect = target.getBoundingClientRect();
  const vw = doc.documentElement.clientWidth;
  const vh = doc.documentElement.clientHeight;
  if (rect.width < 4 || rect.height < 4 || rect.x < 0 || rect.y < 0 || rect.x + rect.width > vw || rect.y + rect.height > vh) return null;
  const fractions = [[0.5, 0.5], [0.2, 0.2], [0.8, 0.2], [0.2, 0.8], [0.8, 0.8]] as const;
  for (const [a, b] of fractions) {
    const chain = doc.elementsFromPoint(rect.x + a * rect.width, rect.y + b * rect.height);
    const top = chain[0];
    if (!top || target.contains(top) || top.contains(target) || !chain.slice(1).some((hit) => target.contains(hit))) return null;
  }
  return [rect.x, rect.y, rect.width, rect.height, vw, vh];
}

/** 判定当前业务状态显式要求可操作的目标；可达只代表可交互，不代表视觉像素未被覆盖。 */
export const probeClickReachability: typeof PublicProbe = async (locator, timeoutMs = 1000) => {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 50 || timeoutMs > 10_000) {
    throw new RangeError('timeoutMs 必须是 50 到 10000 之间的整数');
  }
  try {
    // 驱动会等待可见、稳定、启用并能接收事件。试点按可能滚动页面，但不会点击控件或提交业务操作。
    await locator.click({ trial: true, timeout: timeoutMs });
    return 'reachable';
  } catch (error) {
    // 严格定位异常也可能是多匹配；除此之外不能从错误文本猜测原因。
    try {
      const count = await locator.count();
      if (count === 0) return 'missing';
      if (count !== 1) return 'ambiguous';
      if (!(error instanceof Error) || error.name !== 'TimeoutError') return 'inconclusive';
      if (!await locator.isVisible()) return 'hidden';
      const diagnosticTimeout = Math.min(250, timeoutMs);
      if (!await locator.isEnabled({ timeout: diagnosticTimeout })) return 'disabled';
      const first = await locator.evaluate(sampleForeignHits, undefined, { timeout: diagnosticTimeout });
      if (!first) return 'inconclusive';
      await delay(40);
      const second = await locator.evaluate(sampleForeignHits, undefined, { timeout: diagnosticTimeout });
      return second && first.every((v, i) => v === second[i]) ? 'occluded' : 'inconclusive';
    } catch {
      return 'inconclusive';
    }
  }
};
