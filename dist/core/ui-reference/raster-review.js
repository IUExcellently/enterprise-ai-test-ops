import { canonicalJson } from '../assets/index.js';
import { digestTableBytes } from '../table-intake/review.js';
import { compareApprovedRasterRegions, pixelRegionDesignDigest } from './pixel-regions.js';
const hash = (v) => digestTableBytes(Buffer.from(v));
const deny = () => { throw Error('raster-review-rejected'); };
export const rasterReviewDigest = (slots) => hash(Buffer.from(canonicalJson({ version: 1, slots })));
const validWord = (x) => typeof x === 'string' && /^[\p{L}\p{N}][\p{L}\p{N} ._:/-]{0,95}$/u.test(x);
function checkEnv(e) {
    if (!e || Object.keys(e).sort().join(',') !== 'language,page,platform,theme' || !Object.values(e).every(validWord))
        deny();
}
/** 离线工程对照。差异图仅含零和差异标记，不返回源图像；不采集、不落盘、不签署正式证据。 */
export function compareRasterReview(slots, pin, frames) {
    if (!Array.isArray(slots) || !slots.length || slots.length > 12 || !Array.isArray(frames) || frames.length > slots.length)
        return deny();
    const ids = new Set(), map = new Map();
    let total = 0;
    for (const slot of slots) {
        const { id, design, environment, referenceDigest } = slot;
        checkEnv(environment);
        if (!validWord(id) || ids.has(id) || !/^sha256:[a-f0-9]{64}$/u.test(referenceDigest) ||
            !Number.isSafeInteger(design.size.width) || !Number.isSafeInteger(design.size.height) ||
            design.size.width < 1 || design.size.height < 1 || design.size.width > 4096 || design.size.height > 4096 ||
            !Array.isArray(design.regions) || !design.regions.length || design.regions.length > 16)
            return deny();
        total += design.size.width * design.size.height;
        if (total > 8000000)
            return deny();
        ids.add(id);
    }
    if (rasterReviewDigest(slots) !== pin)
        return deny();
    for (const frame of frames) {
        if (!ids.has(frame.id) || map.has(frame.id))
            return deny();
        checkEnv(frame.environment);
        map.set(frame.id, frame);
    }
    const views = slots.map(slot => {
        const row = { id: slot.id, environment: slot.environment, viewport: slot.design.size, referenceDigest: slot.referenceDigest };
        const frame = map.get(slot.id);
        if (!frame)
            return { ...row, status: 'not-run', reason: 'missing-frame', regions: [], mask: null };
        if (canonicalJson(frame.environment) !== canonicalJson(slot.environment))
            return { ...row, status: 'indeterminate', reason: 'environment-mismatch', regions: [], mask: null };
        const { design } = slot, { width, height } = design.size;
        if (frame.reference.byteLength !== width * height * 4 || hash(frame.reference) !== slot.referenceDigest)
            return deny();
        const result = compareApprovedRasterRegions(frame.reference, frame.actual, frame.context, design, pixelRegionDesignDigest(design));
        if (result.status === 'indeterminate')
            return { ...row, status: result.status, reason: result.reason, regions: [], mask: null };
        const bitmap = new Uint8Array(width * height);
        for (const { rect, maxChannelDelta, exclusions } of design.regions) {
            for (let y = rect.y; y < rect.y + rect.height; y++)
                for (let x = rect.x; x < rect.x + rect.width; x++) {
                    if (exclusions.some(({ rect: r }) => x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height))
                        continue;
                    const p = y * width + x;
                    for (let k = 0; k < 4; k++)
                        if (Math.abs(frame.reference[4 * p + k] - frame.actual[4 * p + k]) > maxChannelDelta) {
                            bitmap[p] = 255;
                            break;
                        }
                }
        }
        // 标准二进制灰度图；白点表示任一已审区域超出通道容差，未比较区域仍为黑色。
        const mask = Buffer.concat([Buffer.from('P5\n' + width + ' ' + height + '\n255\n'), bitmap]);
        return { ...row, status: result.status, reason: null, regions: result.regions, mask, maskDigest: hash(mask), actualDigest: hash(frame.actual) };
    });
    return { version: 1, kind: 'offline-engineering-raster-review', formalGate: false, collectionAuthorized: false,
        required: views.length, compared: views.filter(x => x.mask !== null).length, views };
}
