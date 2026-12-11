// 仅检查调用者明确提供的字节，不访问安装目录，不解析、不安装、不执行归档。
import { createHash } from 'node:crypto';
import { prepareChromeExplorationConfig, verifyChromeExplorationConfig } from './index.js';

export function preflightChromeExplorationArtifact(pin: unknown, proposal: unknown, archive: Uint8Array) {
  const expected = prepareChromeExplorationConfig(pin);
  if (!verifyChromeExplorationConfig(pin, proposal)) throw new Error('探索配置与审核提案不符');
  if (!(archive instanceof Uint8Array) || archive.byteLength < 1 || archive.byteLength > 32 * 1024 * 1024)
    throw new Error('包字节为空或超过预算');
  const integrity = 'sha512-' + createHash('sha512').update(archive).digest('base64');
  if (integrity !== expected.artifact.integrity) throw new Error('包字节与审核摘要不符');
  return { status: 'archive-bytes-match', version: expected.artifact.version, integrity, bytes: archive.byteLength,
    installed: false, connected: false, authorization: 'none' } as const;
}

export interface ChromeViewportRequest {
  requestDigest: string; width: number; height: number; dpr: number; zoom: number;
  device: 'desktop' | 'mobile-emulation' | 'tablet-emulation';
}

function record(value: unknown, fields: string[]): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return false;
  return Reflect.ownKeys(value).length === fields.length && fields.every(k => {
    const d = Object.getOwnPropertyDescriptor(value, k);
    return d !== undefined && d.enumerable === true && 'value' in d;
  });
}
const deviceModes = ['desktop', 'mobile-emulation', 'tablet-emulation'];
function dim(v: unknown) { return Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 32768; }
function ratio(v: unknown) { return typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= 16; }
function digest(v: unknown) { return typeof v === 'string' && /^[a-f0-9]{64}$/.test(v); }
function base(v: Record<string, unknown>) {
  return digest(v.requestDigest) && dim(v.width) && dim(v.height) && ratio(v.dpr) && ratio(v.zoom) && typeof v.device === 'string' && deviceModes.includes(v.device);
}
const keys = ['requestDigest', 'width', 'height', 'dpr', 'zoom', 'device'];
// 回执只接受受信驱动已取得的顶层窗口元数据；不从结果反推授权、浏览器身份或业务事实。
export function inspectChromeViewport(request: ChromeViewportRequest, observation: unknown) {
  if (!record(request, keys) || !base(request)) throw new Error('无效视口审核请求');
  const blocked = (reason: string) => ({ status: 'indeterminate', reason, formal: false } as const);
  if (!record(observation, [...keys, 'surface', 'frame', 'chromeVersion'])) return blocked('unexpected-or-missing-fields');
  if (!base(observation) || typeof observation.chromeVersion !== 'string' ||
      !/^\d{1,5}(\.\d{1,5}){3}$/.test(observation.chromeVersion)) return blocked('invalid-measurement');
  if (observation.requestDigest !== request.requestDigest) return blocked('different-request');
  if (observation.surface !== 'dedicated-window' || observation.frame !== 'top') return blocked('not-dedicated-top-window');
  const actual = { width: observation.width as number, height: observation.height as number, dpr: observation.dpr as number,
    zoom: observation.zoom as number, device: observation.device as ChromeViewportRequest['device'], chromeVersion: observation.chromeVersion };
  const differences = (['width','height','dpr','zoom','device'] as const).filter(k => request[k] !== actual[k]);
  return { status: differences.length ? 'viewport-mismatch' : 'viewport-match', actual, differences, formal: false } as const;
}
