import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { prepareChromeExplorationConfig } from './index.js';
import { inspectChromeViewport, preflightChromeExplorationArtifact } from './offline.js';

const bytes = Buffer.from('仅用于摘要比对的合成字节');
const pin = { version: '1.2.3', integrity: 'sha512-' + createHash('sha512').update(bytes).digest('base64') };
const proposal = prepareChromeExplorationConfig(pin);
const request = { requestDigest: 'a'.repeat(64), width: 390, height: 844, dpr: 2, zoom: 1, device: 'mobile-emulation' } as const;
const observed = { ...request, surface: 'dedicated-window', frame: 'top', chromeVersion: '158.0.8127.37' };

describe('离线探索交接', () => {
  it('摘要只证明提供的字节相同，不证明安装、授权或连接', () => {
    expect(preflightChromeExplorationArtifact(pin, proposal, bytes)).toMatchObject({ status: 'archive-bytes-match', installed: false, connected: false, authorization: 'none' });
    expect(() => preflightChromeExplorationArtifact(pin, proposal, Buffer.from('不同的合成归档'))).toThrow();
    expect(() => preflightChromeExplorationArtifact(pin, { ...proposal, args: [] }, bytes)).toThrow();
    expect(() => preflightChromeExplorationArtifact(pin, proposal, Buffer.alloc(0))).toThrow();
  });
  it('视口匹配不提升为真机、业务、证据或门禁通过', () => {
    expect(inspectChromeViewport(request, observed)).toMatchObject({ status:'viewport-match', formal:false, differences:[] });
    expect(inspectChromeViewport(request,{ ...observed, width:375, device:'desktop' })).toMatchObject({ status:'viewport-mismatch', differences:['width','device'] });
  });
  it.each([{ surface:'embedded' },{ frame:'iframe' },{ requestDigest:'b'.repeat(64) },{ width:0 },{ zoom:Infinity },{ chromeVersion:'unknown' },{ dom:'不可保留的文本' }])('拒绝不具可比性或超范围的回执 %#', extra => {
    const result = inspectChromeViewport(request,{ ...observed, ...extra });
    expect(result.status).toBe('indeterminate'); expect(result).not.toHaveProperty('actual');
    expect(JSON.stringify(result)).not.toContain('不可保留的文本');
  });
  it('不调用观测中的属性读取器', () => {
    expect(inspectChromeViewport(request, { ...observed, get width() { throw Error('不应执行'); } }).status).toBe('indeterminate');
  });
});
