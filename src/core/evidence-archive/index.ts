import { contentDigest } from '../assets/digest.js';
import { isValidAssetId } from '../assets/ids.js';
import { parseAssetBytes } from '../assets/parse.js';

const LIMIT = { manifest: 128 * 1024, files: 256, file: 32 * 1024 * 1024, total: 128 * 1024 * 1024 };
type Entry = { path: string; digest: string; size: number };
const object = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x);
const hash = (x: unknown): x is string => typeof x === 'string' && x.length === 71 && /^sha256:[0-9a-f]{64}$/.test(x);

/** 仅接受便携 ASCII 子集。拒绝歧义，不按宿主路径规则隐式修复。 */
function portable(x: unknown): x is string {
  return typeof x === 'string' && x.length <= 240 && x.split('/').every(s =>
    s.length > 0 && s.length <= 96 && !/[^a-zA-Z0-9._-]/.test(s) && !s.startsWith('.') && !s.endsWith('.') &&
    !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s));
}
function entries(input: unknown): Entry[] {
  if (!Array.isArray(input) || input.length === 0 || input.length > LIMIT.files) throw new Error('条目数无效');
  const files = new Set<string>(), directories = new Map<string, string>();
  let total = 0;
  const result: Entry[] = [];
  for (const item of input) {
    if (!object(item) || Object.keys(item).sort().join(',') !== 'digest,path,size') throw new Error('条目字段无效');
    const { path, digest, size } = item;
    if (!portable(path) || !hash(digest) || typeof size !== 'number' || !Number.isSafeInteger(size) ||
      size < 0 || size > LIMIT.file || (total += size) > LIMIT.total) throw new Error('路径、摘要或容量无效');
    const key = path.toLowerCase();
    if (files.has(key) || directories.has(key)) throw new Error('路径冲突');
    for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) {
      const prefix = path.slice(0, i), lower = prefix.toLowerCase();
      if (files.has(lower) || (directories.has(lower) && directories.get(lower) !== prefix)) throw new Error('目录冲突');
      directories.set(lower, prefix);
    }
    files.add(key);
    result.push({ path, digest, size });
  }
  return result.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}

/** 合成快照格式，不是产品分发格式。sourceDigest 为已独立核验的源运行记录字节摘要。 */
export function archiveFingerprint(bytes: Uint8Array): string {
  if (bytes.length > LIMIT.manifest) throw new Error('清单超限');
  const doc = parseAssetBytes(bytes, 'archive.json', 'json');
  if (!doc.ok || !object(doc.value)) throw new Error('清单格式无效');
  const v = doc.value;
  if (Object.keys(v).sort().join(',') !== 'entries,runId,sourceDigest,version' || v.version !== 1 ||
    typeof v.runId !== 'string' || v.runId.length !== 30 || !isValidAssetId('TestRun', v.runId) || !hash(v.sourceDigest)) {
    throw new Error('清单头无效');
  }
  return contentDigest({ version: 1, runId: v.runId, sourceDigest: v.sourceDigest, entries: entries(v.entries) });
}

/** inventory 必须来自独立完整枚举和逐件读取得到的实测值；纯规则不验证文件系统或还原可用性。 */
export function assessArchiveFacts(bytes: Uint8Array, expected: string | null, inventory: unknown): 'matched' | 'rejected' | 'unknown' {
  try {
    const fingerprint = archiveFingerprint(bytes);
    if (expected !== null && (!hash(expected) || expected !== fingerprint)) return 'rejected';
    if (inventory === null) return 'unknown';
    const parsed = parseAssetBytes(bytes, 'archive.json', 'json');
    if (!parsed.ok || !object(parsed.value)) return 'rejected';
    const observed = entries(inventory);
    if (contentDigest({ entries: observed }) !== contentDigest({ entries: entries(parsed.value.entries) })) return 'rejected';
    return expected === null ? 'unknown' : 'matched';
  } catch { return 'rejected'; }
}
