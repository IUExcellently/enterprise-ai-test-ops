import { expect, it } from 'vitest';
import type { Evidence } from '../assets/index.js';
import { matchesDeclarativeObservation, type Row } from './model.js';

const row: Row = { caseId: 'tc-synthetic', version: 1, configuration: 'local', executionId: 'exe-synthetic',
  title: '正常对照', status: 'Passed', attempts: [{ number: 1, status: 'Passed', steps: [] }], evidence: [] };
const digest = 'sha256:' + 'a'.repeat(64);
const evidence: Evidence = {
  schemaVersion: 1, kind: 'Evidence', id: 'ev-synthetic', run: { id: 'run-synthetic' },
  execution: { id: 'exe-synthetic' }, attempt: 1, type: 'other', nature: 'derived',
  description: 'Playwright 附件 declarative-api-observations（已按规则脱敏）',
  createdAt: '2026-12-10T00:00:00Z', recordedBy: { type: 'program', id: 'fixture' },
  digest, size: 48, mediaType: 'application/json', location: { path: 'artifacts/result.json' },
  redaction: { status: 'redacted' }, classification: 'confidential',
};
const check = (items: Evidence[], expectedDigest: string | undefined) =>
  matchesDeclarativeObservation(items, 'run-synthetic', expectedDigest, row);

it('只接受当前运行及尝试、大小受限、经过脱敏且摘要匹配的唯一观测', () => {
  expect(check([evidence], digest)).toBe(true);
  expect(check([], digest)).toBe(false);
  expect(check([evidence, evidence], digest)).toBe(false);
  expect(check([evidence], undefined)).toBe(false);
  expect(check([evidence], 'sha256:' + 'b'.repeat(64))).toBe(false);
  for (const patch of [
    { run: { id: 'other' } }, { execution: { id: 'other' } }, { attempt: 2 },
    { size: 0 }, { size: 65537 }, { mediaType: 'text/plain' }, { classification: 'public' },
    { nature: 'raw' }, { redaction: { status: 'pending' } }, { description: '其他观测' },
  ] satisfies Partial<Evidence>[]) expect(check([{ ...evidence, ...patch }], digest)).toBe(false);
});
