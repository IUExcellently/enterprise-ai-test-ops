// 区域截图的比较前置契约：没有写入、自动批准或解析截图内文字的行为。
import { createHash } from 'node:crypto';

export interface VisualProfile {
  browser: string;
  browserVersion: string;
  driverVersion: string;
  os: string;
  osRelease: string;
  arch: string;
  project: string;
  viewportWidth: number;
  viewportHeight: number;
  dpr: number;
  glyphSet: string;
  fixtureDigest: string;
  region: string;
  colorScheme: string;
}

export interface VisualReferenceInput {
  readonly key: string;
  readonly revision: number;
  readonly environment: VisualProfile;
  readonly manifest: unknown;
  readonly image: Uint8Array | null;
}

type Refusal = 'invalid-binding' | 'missing-reference' | 'invalid-reference' | 'wrong-provenance' | 'environment-mismatch' | 'digest-mismatch' | 'missing-approval' | 'invalid-approval';
type Outcome = { ok: false; reason: Refusal } | { ok: true; image: Buffer; digest: string; bindingDigest: string; use: 'human-reviewed' | 'synthetic-fixture' };
const fields = [
  'browser', 'browserVersion', 'driverVersion', 'os', 'osRelease', 'arch', 'project', 'viewportWidth', 'viewportHeight', 'dpr',
  'glyphSet', 'fixtureDigest', 'region', 'colorScheme',
] as const satisfies readonly (keyof VisualProfile)[];
const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const digestOf = (input: Uint8Array | string): string => 'sha256:' + createHash('sha256').update(input).digest('hex');
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const safeName = (s: unknown): s is string => typeof s === 'string' && /^[a-z][a-z0-9._-]{0,95}$/.test(s);
const hashString = (s: unknown): s is string => typeof s === 'string' && /^sha256:[0-9a-f]{64}$/.test(s);
function validEnvironment(e: unknown): e is VisualProfile {
  if (!isRecord(e) || Object.keys(e).length !== fields.length) return false;
  return fields.every(k => {
    const value = e[k];
    if (k === 'viewportWidth' || k === 'viewportHeight') return Number.isSafeInteger(value) && Number(value) > 0 && Number(value) <= 32768;
    if (k === 'dpr') return typeof value === 'number' && Number.isFinite(value) && value > 0 && value <= 16;
    if (k === 'fixtureDigest') return hashString(value);
    return typeof value === 'string' && value.length > 0 && value.length <= 128 && !/[\r\n]/.test(value);
  });
}

/** 对固定顺序的完整绑定求摘要，审核材料可复算；它不是身份签名。 */
export function visualBindingDigest(key: string, revision: number, digest: string, env: VisualProfile): string {
  return digestOf(JSON.stringify([1, key, revision, digest, ...fields.map(k => env[k])]));
}

function verify(input: VisualReferenceInput, use: 'human-reviewed' | 'synthetic-fixture', approval?: unknown): Outcome {
  const m = input.manifest;
  if (!safeName(input.key) || !Number.isSafeInteger(input.revision) || input.revision < 1 || !validEnvironment(input.environment)) return { ok: false, reason: 'invalid-binding' };
  if (m == null || input.image == null) return { ok: false, reason: 'missing-reference' };
  if (!isRecord(m) || m.schemaVersion !== 1 || m.kind !== 'VisualBaseline' || m.key !== input.key || m.revision !== input.revision || !hashString(m.digest)) return { ok: false, reason: 'invalid-reference' };
  if (m.provenance !== (use === 'human-reviewed' ? 'candidate' : 'synthetic-fixture')) return { ok: false, reason: 'wrong-provenance' };
  const current = input.environment;
  const profile = m.environment;
  if (!validEnvironment(profile) || fields.some(k => profile[k] !== current[k])) return { ok: false, reason: 'environment-mismatch' };
  if (!(input.image instanceof Uint8Array) || input.image.byteLength < 33 || input.image.byteLength > 8 * 1024 * 1024) return { ok: false, reason: 'invalid-reference' };
  // 先复制再求摘要；调用方只从这里的字节构造比较副本，不重新打开原始基线路径。
  const bytes = Buffer.from(input.image);
  if (!bytes.subarray(0, 8).equals(pngHeader) || bytes.toString('ascii', 12, 16) !== 'IHDR') return { ok: false, reason: 'invalid-reference' };
  const digest = digestOf(bytes);
  if (digest !== m.digest) return { ok: false, reason: 'digest-mismatch' };
  const bindingDigest = visualBindingDigest(input.key, input.revision, digest, current);
  if (use === 'human-reviewed') {
    if (approval == null) return { ok: false, reason: 'missing-approval' };
    if (!isRecord(approval) || approval.schemaVersion !== 1 || approval.kind !== 'VisualBaselineApproval' || approval.status !== 'approved' ||
        approval.reviewerType !== 'human' || !safeName(approval.reviewerId) || typeof approval.approvedAt !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(approval.approvedAt) || !Number.isFinite(Date.parse(approval.approvedAt)) ||
        approval.bindingDigest !== bindingDigest) return { ok: false, reason: 'invalid-approval' };
  }
  return { ok: true, image: bytes, digest, bindingDigest, use };
}

/** 正式消费方必须从独立且受控的审核渠道传入记录，不能从页面、需求文件或候选清单提取身份。 */
export function verifyApprovedVisualReference(input: VisualReferenceInput, trustedApproval: unknown): Outcome {
  return verify(input, 'human-reviewed', trustedApproval);
}

/** 独立的合成对照入口，绝不返回人工已批准状态。 */
export function verifySyntheticVisualFixture(input: VisualReferenceInput): Outcome {
  return verify(input, 'synthetic-fixture');
}
