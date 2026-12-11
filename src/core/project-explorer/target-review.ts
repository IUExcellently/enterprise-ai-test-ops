import { createHash } from 'node:crypto';
import { prepareTargetPreview } from './target-preview.js';

const keys = ['version','target','projectId','sessionId','roleId','validFrom','validUntil','maxTotalBytes','maxDurationMs'];
function invalid(): never { throw new Error('目标观察审核材料不完整或超出范围，不允许联网'); }

function id(value: unknown): string {
  if (typeof value !== 'string' || value.length > 64 || !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(value) || /\s/.test(value)) return invalid();
  return value;
}

function utc(value: unknown): string {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(value)) return invalid();
  const ms = Date.parse(value);
  if (!Number.isFinite(ms) || new Date(ms).toISOString() !== value) return invalid();
  return value;
}

function bounded(value: unknown, max: number): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > max) return invalid();
  return value;
}

/** 仅生成可重算、无权限的离线审核材料；日期为拟议窗口，不读取时钟、不验签、不启动会话。 */
export function prepareTargetReview(input: unknown) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid();
  const data = input as Record<string,unknown>;
  if (Object.keys(data).length !== keys.length || keys.some(key => !Object.hasOwn(data,key)) || data.version !== 1) return invalid();
  const target = prepareTargetPreview(data.target);
  const validFrom = utc(data.validFrom), validUntil = utc(data.validUntil);
  const windowMs = Date.parse(validUntil) - Date.parse(validFrom);
  if (windowMs <= 0 || windowMs > 24 * 60 * 60 * 1000) return invalid();
  const maxTotalBytes = bounded(data.maxTotalBytes, 64 * 1024 * 1024);
  const maxDurationMs = bounded(data.maxDurationMs, Math.min(windowMs, 15 * 60 * 1000));
  const material = {
    version: 1 as const, purpose: 'target-observation-review' as const,
    projectId: id(data.projectId), sessionId: id(data.sessionId), roleId: id(data.roleId),
    targetScopeDigest: target.scopeDigest, validFrom, validUntil, maxTotalBytes, maxDurationMs,
    proposedAction: 'observe-only' as const,
  };
  const reviewDigest = createHash('sha256').update(JSON.stringify(material)).digest('hex');
  return { ...material, reviewDigest, target, reviewStatus: 'unsigned-proposal' as const,
    status: 'blocked-no-transport' as const, networkRequests: 0 as const, executionAuthorized: false as const };
}
