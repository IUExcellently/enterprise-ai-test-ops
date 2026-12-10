import { contentDigest } from '../assets/digest.js';
import { isValidAssetId } from '../assets/ids.js';
import type { Evidence } from '../assets/generated/types.js';
import { compareText } from '../assets/issues.js';
import { parseAssetBytes } from '../assets/parse.js';

export const HOLD_MAX_BYTES = 2048;
export type HoldReason = 'triage' | 'investigation' | 'audit';
export interface HoldRecord {
  readonly version: 1;
  readonly runId: string;
  readonly snapshotDigest: string;
  readonly reason: HoldReason;
}
interface Binding {
  readonly runId: string;
  readonly startedAt: string;
  readonly finishedAt: string | null;
  readonly items: readonly Pick<Evidence, 'id' | 'digest' | 'size'>[];
}
const reasonOk = (r: unknown): r is HoldReason => r === 'triage' || r === 'investigation' || r === 'audit';
const digestOk = (d: unknown): d is string => typeof d === 'string' && d.length === 71 && /^sha256:[a-f0-9]{64}$/.test(d);
const runOk = (r: unknown): r is string => typeof r === 'string' && r.length === 30 && isValidAssetId('TestRun', r);
const timestampOk = (s: unknown): s is string => typeof s === 'string' && s.length > 0 && s.length <= 128;

/** 本地锁绑定已核验的快照事实，不提供身份认证或删除授权。 */
export function makeHoldRecord(binding: Binding, reason: HoldReason): HoldRecord {
  const { runId, startedAt, finishedAt } = binding;
  if (!runOk(runId) || !reasonOk(reason) || !timestampOk(startedAt) || !(finishedAt === null || timestampOk(finishedAt))) {
    throw new Error('运行保留锁绑定无效');
  }
  const seen = new Set<string>();
  const items = binding.items.map(({ id, digest, size }) => {
    if (typeof id !== 'string' || id.length !== 29 || !isValidAssetId('Evidence', id) || seen.has(id) ||
        !digestOk(digest) || !Number.isSafeInteger(size) || size < 0) throw new Error('证据保留锁绑定无效或重复');
    seen.add(id);
    return { id, digest, size };
  }).sort((a, b) => compareText(a.id, b.id));
  return { version: 1, runId, snapshotDigest: contentDigest({ runId, startedAt, finishedAt, items }), reason };
}

/** 对未知字段、重复键、超限内容以及损坏的记录一律报错，不推断为未锁定。 */
export function parseHoldRecord(bytes: Uint8Array): HoldRecord {
  if (bytes.byteLength > HOLD_MAX_BYTES) throw new Error('运行保留锁超过大小限制');
  const parsed = parseAssetBytes(bytes, 'hold.json', 'json');
  if (!parsed.ok || typeof parsed.value !== 'object' || !parsed.value || Array.isArray(parsed.value)) throw new Error('运行保留锁格式无效');
  const value = parsed.value as Record<string, unknown>;
  const { version, runId, snapshotDigest, reason } = value;
  if (Object.keys(value).sort().join(',') !== 'reason,runId,snapshotDigest,version' ||
      version !== 1 || !runOk(runId) || !digestOk(snapshotDigest) || !reasonOk(reason)) throw new Error('运行保留锁字段无效');
  return { version, runId, snapshotDigest, reason };
}
