import { contentDigest } from '../assets/digest.js';
import { isValidAssetId } from '../assets/ids.js';
import { parseAssetBytes } from '../assets/parse.js';
const LIMIT = { manifest: 128 * 1024, files: 256, file: 32 * 1024 * 1024, total: 128 * 1024 * 1024 };
const object = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
const hash = (x) => typeof x === 'string' && x.length === 71 && /^sha256:[0-9a-f]{64}$/.test(x);
/** 仅接受便携 ASCII 子集。拒绝歧义，不按宿主路径规则隐式修复。 */
function portable(x) {
    return typeof x === 'string' && x.length <= 240 && x.split('/').every(s => s.length > 0 && s.length <= 96 && !/[^a-zA-Z0-9._-]/.test(s) && !s.startsWith('.') && !s.endsWith('.') &&
        !/^(con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(s));
}
/** v2 仅放行正式闭包的已知路径，@ 仅在规范资产版本分隔符位置合法。 */
function allowed(x, runId) {
    if (!runId)
        return portable(x);
    if (typeof x !== 'string')
        return false;
    const snap = /^snapshot\/([a-z0-9-]+)@([1-9][0-9]*)\.(json|yaml|yml)$/.exec(x);
    if (snap)
        return portable(x.replace('@', '-')) && Number.isSafeInteger(Number(snap[2])) &&
            ['Requirement', 'AcceptanceCriterion', 'QualityGatePolicy', 'TestCase'].some(k => isValidAssetId(k, snap[1]));
    if (!portable(x))
        return false;
    if (x === runId + '.json')
        return true;
    const record = /^(executions|evidence)\/([a-z0-9-]+)\.json$/.exec(x);
    if (record)
        return isValidAssetId(record[1] === 'executions' ? 'ExecutionRecord' : 'Evidence', record[2]);
    const artifact = /^artifacts\/([^/]+)\/(?:[a-zA-Z0-9_-]+\/)?[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.exec(x);
    return !!artifact && isValidAssetId('ExecutionRecord', artifact[1]);
}
export const SCENARIO_BINDING_PATH = 'web-scenario-binding.txt';
export const TABLE_BINDING_PATH = 'table-core-binding.txt';
const sidecar = (path) => path === SCENARIO_BINDING_PATH || path === TABLE_BINDING_PATH;
function entries(input, runId, binding) {
    if (!Array.isArray(input) || input.length === 0 || input.length > LIMIT.files)
        throw new Error('条目数无效');
    const files = new Set(), directories = new Map();
    let total = 0;
    const result = [];
    for (const item of input) {
        if (!object(item) || Object.keys(item).sort().join(',') !== 'digest,path,size')
            throw new Error('条目字段无效');
        const { path, digest, size } = item;
        const bound = !!runId && !!binding && sidecar(path) && digest === binding && typeof size === 'number' && size > 0 && size <= 2048;
        if ((!allowed(path, runId) && !bound) || typeof path !== 'string' || !hash(digest) || typeof size !== 'number' || !Number.isSafeInteger(size) ||
            size < 0 || size > LIMIT.file || (total += size) > LIMIT.total)
            throw new Error('路径、摘要或容量无效');
        const key = path.toLowerCase();
        if (files.has(key) || directories.has(key))
            throw new Error('路径冲突');
        for (let i = path.indexOf('/'); i !== -1; i = path.indexOf('/', i + 1)) {
            const prefix = path.slice(0, i), lower = prefix.toLowerCase();
            if (files.has(lower) || (directories.has(lower) && directories.get(lower) !== prefix))
                throw new Error('目录冲突');
            directories.set(lower, prefix);
        }
        files.add(key);
        result.push({ path, digest, size });
    }
    return result.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
}
/** 合成快照格式，不是产品分发格式。sourceDigest 为已独立核验的源运行记录字节摘要。 */
export function archiveFingerprint(bytes) {
    if (bytes.length > LIMIT.manifest)
        throw new Error('清单超限');
    const doc = parseAssetBytes(bytes, 'archive.json', 'json');
    if (!doc.ok || !object(doc.value))
        throw new Error('清单格式无效');
    const v = doc.value;
    const binding = v.bindingDigest;
    if (binding !== undefined && (v.version !== 2 || !hash(binding)))
        throw new Error('旁车归档锚点无效');
    if (Object.keys(v).sort().join(',') !== (binding === undefined ? 'entries,runId,sourceDigest,version' : 'bindingDigest,entries,runId,sourceDigest,version') || (v.version !== 1 && v.version !== 2) ||
        typeof v.runId !== 'string' || v.runId.length !== 30 || !isValidAssetId('TestRun', v.runId) || !hash(v.sourceDigest)) {
        throw new Error('清单头无效');
    }
    const id = v.runId;
    const items = entries(v.entries, v.version === 2 ? id : undefined, binding);
    if (binding && items.filter(e => sidecar(e.path) && e.digest === binding).length !== 1)
        throw new Error('缺少受绑定的旁车');
    if (v.version === 2 && !items.some(e => e.path === id + '.json' && e.digest === v.sourceDigest))
        throw new Error('源运行记录未绑定');
    return contentDigest({ version: v.version, runId: v.runId, sourceDigest: v.sourceDigest, entries: items, ...(binding ? { bindingDigest: binding } : {}) });
}
/** inventory 必须来自独立完整枚举和逐件读取得到的实测值；纯规则不验证文件系统或还原可用性。 */
export function assessArchiveFacts(bytes, expected, inventory) {
    try {
        const fingerprint = archiveFingerprint(bytes);
        if (expected !== null && (!hash(expected) || expected !== fingerprint))
            return 'rejected';
        if (inventory === null)
            return 'unknown';
        const parsed = parseAssetBytes(bytes, 'archive.json', 'json');
        if (!parsed.ok || !object(parsed.value))
            return 'rejected';
        const id = parsed.value.version === 2 ? String(parsed.value.runId) : undefined;
        const binding = typeof parsed.value.bindingDigest === 'string' ? parsed.value.bindingDigest : undefined;
        const observed = entries(inventory, id, binding);
        if (contentDigest({ entries: observed }) !== contentDigest({ entries: entries(parsed.value.entries, id, binding) }))
            return 'rejected';
        return expected === null ? 'unknown' : 'matched';
    }
    catch {
        return 'rejected';
    }
}
