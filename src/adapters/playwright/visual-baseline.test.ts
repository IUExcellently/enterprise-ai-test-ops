import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyApprovedVisualReference, verifySyntheticVisualFixture, visualBindingDigest, type VisualProfile } from './visual-baseline.js';

// 所有对象（包括“批准”）都是纯内存测试数据，不代表用户或任何真实审核人做出决定。
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aVzcAAAAASUVORK5CYII=', 'base64');
const digest = 'sha256:' + createHash('sha256').update(png).digest('hex');
const environment: VisualProfile = { browser: 'chromium', browserVersion: 'fixture-1', driverVersion: 'fixture-1', os: 'fixture', osRelease: '1', arch: 'fixture', project: 'fixture-desktop', viewportWidth: 1440, viewportHeight: 900, dpr: 1, glyphSet: 'synthetic-v1', fixtureDigest: digest, region: 'save-button', colorScheme: 'light' };
const manifest = { schemaVersion: 1, kind: 'VisualBaseline', provenance: 'candidate', key: 'button', revision: 1, digest, environment };
const input = { key: 'button', revision: 1, environment, manifest, image: png };
const approval = { schemaVersion: 1, kind: 'VisualBaselineApproval', status: 'approved', reviewerType: 'human', reviewerId: 'unit-test-only', approvedAt: '2026-01-01T00:00:00Z', bindingDigest: visualBindingDigest('button', 1, digest, environment) };
describe('区域截图的正式批准边界', () => {
  it('批准绑定精确的字节和环境，返回独立的只读来源副本', () => {
    const r = verifyApprovedVisualReference(input, approval);
    expect(r.ok && r.use).toBe('human-reviewed');
    if (!r.ok) throw new Error('测试夹具异常');
    expect(r.image).toEqual(png); expect(r.image).not.toBe(png);
  });
  it('不从候选清单中信任自报的批准，未批准没有可用字节', () => {
    expect(verifyApprovedVisualReference({ ...input, manifest: { ...manifest, approval } }, null)).toEqual({ ok: false, reason: 'missing-approval' });
  });
  it('没有基线或内容与记录不符拒绝', () => {
    expect(verifyApprovedVisualReference({ ...input, image: null }, approval)).toEqual({ ok: false, reason: 'missing-reference' });
    const changed = Buffer.from(png); changed[32] = 64;
    expect(verifyApprovedVisualReference({ ...input, image: changed }, approval)).toEqual({ ok: false, reason: 'digest-mismatch' });
  });
  it('渲染环境、视口或区域改变即拒绝', () => {
    for (const field of ['browserVersion','fixtureDigest','region','viewportWidth','dpr','osRelease'] as const) {
      const value = environment[field];
      const different = typeof value === 'number' ? value + 1 : (field === 'fixtureDigest' ? 'sha256:'+'0'.repeat(64) : value+'2');
      expect(verifyApprovedVisualReference({ ...input, environment: { ...environment, [field]: different } }, approval).ok).toBe(false);
    }
  });
  it('审核绑定旧版本、等待中或非人工均拒绝', () => {
    for (const change of [{ status: 'pending' }, { reviewerType: 'ai' }, { bindingDigest: 'sha256:'+'0'.repeat(64) }, { approvedAt: 'invalid' }]) {
      expect(verifyApprovedVisualReference(input, { ...approval, ...change })).toEqual({ ok: false, reason: 'invalid-approval' });
    }
    expect(verifyApprovedVisualReference({ ...input, revision: 2, manifest: { ...manifest, revision: 2 } }, approval).ok).toBe(false);
  });
  it('合成夹具与正式入口双向隔离', () => {
    const synthetic = { ...input, manifest: { ...manifest, provenance:'synthetic-fixture' } };
    const r = verifySyntheticVisualFixture(synthetic); expect(r.ok && r.use).toBe('synthetic-fixture');
    expect(verifySyntheticVisualFixture(input)).toEqual({ ok:false, reason:'wrong-provenance' });
    expect(verifyApprovedVisualReference(synthetic,approval)).toEqual({ ok:false, reason:'wrong-provenance' });
  });
});
