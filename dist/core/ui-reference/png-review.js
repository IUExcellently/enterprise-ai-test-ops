import { inflateSync } from 'node:zlib';
import { digestTableBytes } from '../table-intake/review.js';
import { isWebFailurePng } from '../run/web-evidence-policy.js';
import { compareRasterReview, rasterReviewDigest } from './raster-review.js';
const fail = () => { throw Error('offline-png-review-rejected'); };
function paeth(a, b, c) {
    const p = a + b - c, da = Math.abs(p - a), db = Math.abs(p - b), dc = Math.abs(p - c);
    return da <= db && da <= dc ? a : db <= dc ? b : c;
}
/** 对已提交的本地图片缓冲区复用 PNG 完整性检查；不接受文件路径，不读取或采集截图。 */
export function decodePinnedReviewPng(bytes, digest, width, height) {
    if (!Buffer.isBuffer(bytes) || bytes.length > 4 * 1024 * 1024 || !Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 ||
        width > 4096 || height > 4096 || width * height > 4_000_000 || digestTableBytes(bytes) !== digest || !isWebFailurePng(bytes, { id: 'review', width, height }))
        return fail();
    const channels = bytes[25] === 2 ? 3 : 4, stride = width * channels, chunks = [];
    for (let at = 8; at < bytes.length;) {
        const n = bytes.readUInt32BE(at);
        if (bytes.toString('ascii', at + 4, at + 8) === 'IDAT')
            chunks.push(bytes.subarray(at + 8, at + 8 + n));
        at += 12 + n;
    }
    const body = inflateSync(Buffer.concat(chunks), { maxOutputLength: (stride + 1) * height });
    const rgba = Buffer.alloc(width * height * 4);
    for (let y = 0; y < height; y++) {
        const row = y * (stride + 1), filter = body[row];
        for (let x = 0; x < stride; x++) {
            const pos = row + x + 1, left = x >= channels ? body[pos - channels] : 0, up = y ? body[pos - stride - 1] : 0, diag = y && x >= channels ? body[pos - stride - 1 - channels] : 0;
            const prediction = filter === 0 ? 0 : filter === 1 ? left : filter === 2 ? up : filter === 3 ? Math.floor((left + up) / 2) : paeth(left, up, diag);
            body[pos] = (body[pos] + prediction) & 255;
            const pixel = y * width + Math.floor(x / channels);
            rgba[4 * pixel + x % channels] = body[pos];
            if (channels === 3)
                rgba[4 * pixel + 3] = 255;
        }
    }
    return rgba;
}
export function compareOfflinePngPair(slot, designPin, frame, reference, actual) {
    if (rasterReviewDigest([slot]) !== designPin)
        return fail();
    const { width, height } = slot.design.size;
    const referenceRgba = decodePinnedReviewPng(reference.bytes, reference.digest, width, height);
    if (digestTableBytes(referenceRgba) !== slot.referenceDigest)
        return fail();
    const actualRgba = decodePinnedReviewPng(actual.bytes, actual.digest, width, height);
    return { ...compareRasterReview([slot], designPin, [{ id: slot.id, ...frame, reference: referenceRgba, actual: actualRgba }]),
        inputKind: 'offline-png-pair', referencePngDigest: reference.digest, actualPngDigest: actual.digest, formalEvidenceCount: 0 };
}
