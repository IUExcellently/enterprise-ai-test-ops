import { createHash } from 'node:crypto';
import { crc32, inflateSync } from 'node:zlib';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
const observation = { name: 'declarative-web-observations', mediaType: 'application/json', maxBytes: 64 * 1024 };
const failure = { name: 'approved-web-failure', mediaType: 'image/png', maxBytes: 8 * 1024 * 1024 };
export const WEB_OBSERVATION_DESCRIPTION = 'Playwright 附件 declarative-web-observations（已按规则脱敏）';
export const WEB_FAILURE_DESCRIPTION = 'Playwright 附件 approved-web-failure';
/** 只有固定模板发出的两类内容获准；名单之外的内容不得进入正式证据。 */
export const WEB_EVIDENCE_POLICY = Object.freeze({ version: 1, default: 'deny',
    whenUnexpected: 'block', observation: Object.freeze(observation), failure: Object.freeze(failure) });
export const WEB_EVIDENCE_POLICY_DIGEST = 'sha256:' + createHash('sha256')
    .update('ai-testops:web-evidence-policy:v1\0').update(canonicalJson(WEB_EVIDENCE_POLICY)).digest('hex');
export function webAttachmentRole(a, failed) {
    if (a.name === observation.name && a.contentType === observation.mediaType)
        return 'observation';
    if (failed && a.name === failure.name && a.contentType === failure.mediaType)
        return 'failure';
    return undefined;
}
/** 只留登记过名称和准确媒体类型的文件附件；不复制未知附件或 stdout/stderr 的名称、路径、正文。 */
export function restrictWebResult(result) {
    const counts = { observation: 0, failure: 0 };
    for (const a of result.attachments) {
        const role = webAttachmentRole(a, result.status === 'failed');
        if (role)
            counts[role]++;
    }
    let denied = Number(!!result.stdout) + Number(!!result.stderr) + (result.deniedEvidence ?? 0);
    const attachments = result.attachments.filter(a => {
        const role = webAttachmentRole(a, result.status === 'failed');
        if (role && counts[role] === 1)
            return true;
        denied++;
        return false;
    });
    return { denied, result: { ...result, attachments, stdout: '', stderr: '' } };
}
const sameKeys = (v, keys) => !!v && typeof v === 'object' &&
    !Array.isArray(v) && Object.keys(v).length === keys.length && keys.every(k => Object.hasOwn(v, k));
/** 验证从安全打开的同一文件取得的原始字节，杜绝额外字段伪装成低敏观测。 */
export function isWebObservation(bytes, view, planDigest, ops, failed) {
    if (bytes.length < 1 || bytes.length > observation.maxBytes)
        return false;
    try {
        const parsed = parseAssetBytes(bytes, 'web-observation.json', 'json');
        if (!parsed.ok)
            return false;
        const value = parsed.value;
        if (!sameKeys(value, ['version', 'configuration', 'planSHA256', 'outcome', 'viewport', 'steps', ...(failed ? ['evidenceCaptured'] : [])]) ||
            value['version'] !== 1 || value['configuration'] !== view.id || value['planSHA256'] !== planDigest || value['outcome'] !== (failed ? 'failed' : 'passed') ||
            (failed && value['evidenceCaptured'] !== true))
            return false;
        const vp = value['viewport'], steps = value['steps'];
        if (!sameKeys(vp, ['width', 'height']) || vp['width'] !== view.width || vp['height'] !== view.height || !Array.isArray(steps) || steps.length !== ops.length)
            return false;
        let frozen = false;
        return steps.every((step, i) => {
            const op = ops[i];
            const reads = op === 'expect-value' || op === 'expect-text';
            if (!sameKeys(step, ['index', 'op', 'status', ...(reads && !frozen ? ['observed'] : [])]) || step['index'] !== i + 1 || step['op'] !== op)
                return false;
            if (frozen)
                return step['status'] === 'not-run';
            const seen = step['observed'];
            if (op === 'expect-value' && !(seen === 'unexpected' || (typeof seen === 'number' && Number.isInteger(seen) && seen >= 0 && seen <= 16)))
                return false;
            if (op === 'expect-text' && (!['Ready', 'Saved', 'Required', 'unexpected'].includes(String(seen)) || typeof seen !== 'string'))
                return false;
            if (step['status'] === 'failed' && reads && failed) {
                frozen = true;
                return true;
            }
            return step['status'] === 'passed';
        }) && frozen === failed;
    }
    catch {
        return false;
    }
}
/** Chromium 无损 PNG：核对真实签名、大小、视口、分块边界和 CRC；拒绝元数据、尾随和其他容器。 */
export function isWebFailurePng(bytes, view) {
    if (bytes.length < 45 || bytes.length > failure.maxBytes || !bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
        return false;
    let state = 'header', srgb = false, channels = 0;
    const compressed = [];
    for (let i = 8; i + 12 <= bytes.length;) {
        const n = bytes.readUInt32BE(i), end = i + 12 + n;
        if (end > bytes.length || crc32(bytes.subarray(i + 4, end - 4)) !== bytes.readUInt32BE(end - 4))
            return false;
        const k = bytes.toString('ascii', i + 4, i + 8), body = bytes.subarray(i + 8, end - 4);
        if (state === 'header') {
            if (k !== 'IHDR' || n !== 13 || body.readUInt32BE(0) !== view.width || body.readUInt32BE(4) !== view.height ||
                body[8] !== 8 || ![2, 6].includes(body[9] ?? 0) || body[10] !== 0 || body[11] !== 0 || body[12] !== 0)
                return false;
            channels = body[9] === 2 ? 3 : 4;
            state = 'data';
        }
        else if (k === 'sRGB' && state === 'data' && !srgb && n === 1 && (body[0] ?? 9) <= 3) {
            srgb = true;
        }
        else if (k === 'IDAT' && n > 0) {
            state = 'end';
            compressed.push(body);
        }
        else if (k === 'IEND' && state === 'end' && n === 0) {
            if (end !== bytes.length)
                return false;
            try {
                const z = Buffer.concat(compressed), stride = 1 + view.width * channels, maxOutputLength = stride * view.height;
                const raw = inflateSync(z, { maxOutputLength, info: true });
                if (!Buffer.isBuffer(raw.buffer) || raw.buffer.length !== maxOutputLength || raw.engine?.bytesWritten !== z.length)
                    return false;
                for (let at = 0; at < raw.buffer.length; at += stride)
                    if ((raw.buffer[at] ?? 255) > 4)
                        return false;
                return true;
            }
            catch {
                return false;
            }
        }
        else
            return false;
        i = end;
    }
    return false;
}
