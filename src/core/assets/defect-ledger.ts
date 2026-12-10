// 台账是 TestRun 的可选内嵌快照，不是单独的新资产种类。摘要绑定审核、来源及完整清单。
import { createHash } from 'node:crypto';
import { canonicalJson } from './digest.js';
import type { RunDefectLedger, TestRun } from './generated/types.js';
import { parseAssetBytes } from './parse.js';
import { createBundledAjv } from './schema.js';
type Pin = NonNullable<NonNullable<TestRun['baseline']>['defectLedger']>;
export const LEDGER_MAX_BYTES = 256 * 1024;
const digestLedger = (s: RunDefectLedger) => 'sha256:' + createHash('sha256').update(canonicalJson(s)).digest('hex');
const validator = () => {
  const fn = createBundledAjv().getSchema<RunDefectLedger>('urn:ai-testops:schema:test-run:1#/$defs/defectLedger');
  if (!fn) throw new Error('缺陷台账 Schema 不可用');
  return fn;
};
let cached: ReturnType<typeof validator> | undefined;
export function ledgerProblems(pin: Pin, project: string | undefined, startedAt: string): string[] {
  const { snapshot: s } = pin;
  const issues: string[] = [];
  if (s.project !== project || !project) issues.push('ledger-project-mismatch');
  if (s.review.status !== 'approved' || s.review.approval?.by.type !== 'human') issues.push('ledger-unapproved');
  if (
    s.review.approval &&
    (Date.parse(s.review.approval.at) < Date.parse(s.asOf) || Date.parse(s.review.approval.at) > Date.parse(startedAt))
  )
    issues.push('ledger-time-order');
  if (new Set(s.defects.map((d) => d.id)).size !== s.defects.length) issues.push('ledger-duplicate-id');
  if (digestLedger(s) !== pin.digest) issues.push('ledger-digest-mismatch');
  return issues;
}
export function prepareLedger(bytes: Uint8Array, project: string | undefined, startedAt: string): Pin {
  if (bytes.byteLength > LEDGER_MAX_BYTES) throw new Error('ledger-limit');
  const parse = parseAssetBytes(bytes, 'defect-ledger.json', 'json');
  if (!parse.ok) throw new Error('ledger-invalid-json');
  const validate = (cached ??= validator());
  if (!validate(parse.value)) throw new Error('ledger-invalid-schema');
  // 上一步已通过生成类型所对应的严格 Schema 校验。
  const snapshot = parse.value as RunDefectLedger;
  const pin: Pin = { snapshot, digest: digestLedger(snapshot) };
  const errors = ledgerProblems(pin, project, startedAt);
  if (errors.length) throw new Error(errors.join(', '));
  return pin;
}
