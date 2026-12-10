import { expect, it } from 'vitest';
import { prepareLedger, ledgerProblems } from './defect-ledger.js';
const t = '2026-01-10T12:00:00Z';
const record = { id: 'def-01jf3k8zad4w7m2n5p6r8t0v1d', severity: 'major', status: 'open' };
const ledger = {
  schemaVersion: 1,
  version: 1,
  project: 'fixture',
  source: 'fixture-registry',
  asOf: '2026-01-10T10:00:00Z',
  complete: true,
  review: { status: 'approved', approval: { by: { id: 'tester', type: 'human' }, at: '2026-01-10T11:00:00Z', scope: 'single' } },
  defects: [record],
};
const prepare = (value: unknown) => prepareLedger(Buffer.from(JSON.stringify(value)), 'fixture', t);
it('台账校验完整性、人工批准、项目、时间、版本、唯一标识及语义枚举', () => {
  expect(prepare({ ...ledger, defects: [] }).snapshot.defects).toHaveLength(0);
  for (const value of [
    { ...ledger, complete: false },
    { ...ledger, schemaVersion: 2 },
    { ...ledger, version: 0 },
    { ...ledger, source: '' },
    { ...ledger, project: 'other' },
    { ...ledger, review: { status: 'in-review' } },
    { ...ledger, review: { status: 'approved' } },
    { ...ledger, asOf: '2027-01-10T10:00:00Z' },
    { ...ledger, defects: [record, record] },
    { ...ledger, defects: [{ ...record, status: 'magic' }] },
    { ...ledger, defects: [{ ...record, severity: 'magic' }] },
  ])
    expect(() => prepare(value)).toThrow(/ledger-/);
  const p = prepare(ledger);
  expect(ledgerProblems({ ...p, snapshot: { ...p.snapshot, defects: [] } }, 'fixture', t)).toContain('ledger-digest-mismatch');
  expect(ledgerProblems({ ...p, snapshot: { ...p.snapshot, review: { ...p.snapshot.review, note: 'changed' } } }, 'fixture', t)).toContain(
    'ledger-digest-mismatch',
  );
});
