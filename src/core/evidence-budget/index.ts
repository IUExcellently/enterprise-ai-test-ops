// 仅盘点已核验的证据记录；不是磁盘用量、容量预留、采集控制或删除授权。
const MiB = 1024 * 1024;
const limits = new Map<string, number>([
  ['log', 2 * MiB], ['screenshot', 8 * MiB], ['trace', 64 * MiB], ['video', 128 * MiB],
]);
const runThresholdBytes = 512 * MiB;
// 其他已支持附件仍采集，但使用较小的通用入库上限；不改变历史盘点语义。
export function evidenceAdmission(type: string, bytes: number, stored: number) {
  if (![bytes, stored].every(n => Number.isSafeInteger(n) && n >= 0)) return '证据容量无法核实';
  if (bytes > (limits.get(type) ?? 5 * MiB)) return '证据超过单件入库预算';
  if (stored > runThresholdBytes - bytes) return '证据超过本次运行累计入库预算';
  return undefined;
}

type Outcome = 'below' | 'at-limit' | 'over' | 'unknown';

export function evidenceInventory(records: readonly { type: string; size: number }[]) {
  let sum = 0n;
  let invalidSizes = 0, unclassifiedItems = 0, itemsAtLimit = 0, itemsOverLimit = 0;
  for (const record of records) {
    const limit = limits.get(record.type);
    if (limit === undefined) unclassifiedItems++;
    if (!Number.isSafeInteger(record.size) || record.size < 0) {
      invalidSizes++;
      continue;
    }
    sum += BigInt(record.size);
    if (limit !== undefined && record.size >= limit) {
      if (record.size === limit) itemsAtLimit++;
      else itemsOverLimit++;
    }
  }
  const runThreshold = BigInt(runThresholdBytes);
  // 已知部分超过阈值时仍可报告超额；存在未知时不能报告低于阈值。
  const runStatus: Outcome = sum > runThreshold ? 'over' : invalidSizes || !records.length ? 'unknown' :
    sum === runThreshold ? 'at-limit' : 'below';
  return {
    version: 1 as const, profile: 'pilot-advisory-v1' as const, scope: 'verified-evidence-records' as const,
    count: records.length, logicalBytes: invalidSizes ? null : sum.toString(), invalidSizes,
    unclassifiedItems, itemsAtLimit, itemsOverLimit, runThresholdBytes, runStatus,
  };
}
