import type { Locator } from '@playwright/test';

/** 无提交的点击探测；只有 reachable 满足“应能交互”的要求。 */
export type Reachability = 'reachable' | 'occluded' | 'missing' | 'ambiguous' | 'hidden' | 'disabled' | 'inconclusive';

/** timeoutMs 为 50–10000 毫秒的试点按时限；失败时另作有限诊断，不输出页面内容。 */
export declare function probeClickReachability(locator: Locator, timeoutMs?: number): Promise<Reachability>;
