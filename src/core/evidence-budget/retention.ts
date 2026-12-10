// 到期预演只描述当前快照，不提供处置令牌；没有完整锁查询的平台永远不能确认可删除。
import { compareText, type Evidence } from '../assets/index.js';
import type { HoldReason } from './hold.js';

type Item = Pick<Evidence, 'id' | 'digest' | 'size' | 'createdAt' | 'retainUntil'>;
export interface RetentionInput {
  runId: string;
  startedAt: string;
  finishedAt: string | null;
  protectedRun: boolean;
  manualHold: boolean;
  persistentHold?: {status:'held';reason:HoldReason} | {status:'not-recorded'|'unverified'};
  now: number;
  items: readonly Item[];
}

function instant(value: string | null | undefined): number | null {
  // 仅支持规范 UTC 秒或毫秒；不把本地时区、模糊日期或自动归一化的无效日期用于到期判定。
  if (!value || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString() === value.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z') ? ms : null;
}

export function previewRetention(input: RetentionInput) {
  const start = instant(input.startedAt), end = instant(input.finishedAt);
  const clockOk = Number.isSafeInteger(input.now) && input.now >= 0 && input.now <= 8640000000000000 &&
    start !== null && end !== null && start <= end && end <= input.now;
  const hold = input.persistentHold ?? {status:'not-recorded' as const};
  const items = [...input.items].sort((a,b)=>compareText(a.id,b.id)).map((e) => {
    const created = instant(e.createdAt), until = instant(e.retainUntil);
    const state = hold.status==='held' ? 'persistent-hold' : hold.status==='unverified' ? 'lock-unverified' :
      input.manualHold ? 'operator-hold' : input.protectedRun ? 'run-protected' :
      !clockOk || created === null || created < start || created > end ? 'clock-unverified' :
      until === null || until < created ? 'policy-unverified' :
      until > input.now ? 'within-retention' : 'due-pending-lock-review';
    return { id:e.id, digest:e.digest, bytes:e.size, state };
  });
  return { reportVersion:1 as const, mode:'read-only-preview' as const, runId:input.runId,
    timeSource:'local-unattested-clock' as const, asOf: clockOk ? new Date(input.now).toISOString() : null,
    lockRegistry:'not-verified' as const, persistentHold:hold, dispositionAuthorized:false as const, items,
    dueCount:items.filter(e=>e.state==='due-pending-lock-review').length };
}
