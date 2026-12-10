import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/parse.js';

type Scalar = string | number | boolean | null;
export interface ApiPlan {
  version: 1;
  target: string;
  steps: { id: string; path: string; expect: { status: number; json?: { field: string; value: Scalar } } }[];
}

function reject(): never { throw new Error('受限 API 计划不符合审核契约'); }
function record(input: unknown, required: string[], optional: string[] = []): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input) ||
      required.some(k => !Object.hasOwn(input, k)) ||
      Object.keys(input).some(k => !required.includes(k) && !optional.includes(k))) reject();
  return input as Record<string, unknown>;
}
const reserved = new Set(['constructor', 'prototype', '__proto__']);
function identifier(input: unknown): input is string {
  return typeof input === 'string' && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/u.test(input) && !reserved.has(input);
}

/** GET 为隐含且唯一的方法；摘要绑定原始字节，而不是规范化后的 JSON。 */
export function reviewApiPlan(bytes: Uint8Array): { plan: ApiPlan; sha256: string } {
  if (bytes.byteLength === 0 || bytes.byteLength > 16_384 || bytes[0] === 0xef) reject();
  const raw = Buffer.from(bytes);
  const result = parseAssetBytes(raw, 'api-plan.json', 'json');
  if (!result.ok) reject();
  const { version, target, steps } = record(result.value, ['version', 'target', 'steps']);
  if (version !== 1 || typeof target !== 'string') reject();
  const m = /^http:\/\/127\.0\.0\.1:([1-9][0-9]{3,4})\/$/u.exec(target);
  if (!m || Number(m[1]) < 1024 || Number(m[1]) > 65535) reject();
  if (!Array.isArray(steps) || steps.length < 1 || steps.length > 16) reject();
  const seen = new Set<string>();
  const plan: ApiPlan = { version, target, steps: steps.map((step: unknown) => {
    const { id, path, expect } = record(step, ['id', 'path', 'expect']);
    if (!identifier(id) || seen.has(id)) reject();
    seen.add(id);
    if (typeof path !== 'string' || path.length > 256 || !/^\/(?:[A-Za-z0-9_-]{1,64}(?:\/[A-Za-z0-9_-]{1,64})*)?$/u.test(path)) reject();
    const e = record(expect, ['status'], ['json']);
    const status = e.status;
    if (typeof status !== 'number' || !Number.isInteger(status) || status < 100 || status > 599) reject();
    if (!Object.hasOwn(e, 'json')) return { id, path, expect: { status } };
    const { field, value } = record(e.json, ['field', 'value']);
    if (!identifier(field) || !(value === null || typeof value === 'boolean' ||
        (typeof value === 'number' && Number.isFinite(value) && Math.abs(value) <= Number.MAX_SAFE_INTEGER) ||
        (typeof value === 'string' && Buffer.byteLength(value) <= 512))) reject();
    return { id, path, expect: { status, json: { field, value } } };
  }) };
  return { plan, sha256: createHash('sha256').update(raw).digest('hex') };
}
