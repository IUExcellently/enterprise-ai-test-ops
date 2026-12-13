import { canonicalJson } from '../assets/index.js';
import { digestTableBytes } from '../table-intake/review.js';
const denied = () => { throw new Error('pixel-region-comparison-rejected'); };
const safeInt = (n) => Number.isSafeInteger(n);
const pixelBudget = 8_000_000;
function covers(outer, inner) {
    return inner && [inner.x, inner.y, inner.width, inner.height].every(safeInt) && inner.width > 0 && inner.height > 0 &&
        inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height;
}
function clashes(a, b) { return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height; }
function point(x, y, r) { return x >= r.x && x < r.x + r.width && y >= r.y && y < r.y + r.height; }
const digest = (v) => typeof v === 'string' && /^sha256:[a-f0-9]{64}$/u.test(v);
export const pixelRegionDesignDigest = (design) => digestTableBytes(Buffer.from(canonicalJson(design)));
/** 仅比较调用者已有的 RGBA 字节。不采集、解码、持久化图像，不签发许可或放行正式门禁。 */
export function compareApprovedRasterRegions(reference, actual, actualContext, design, independentDesignDigest) {
    const { size, context } = design;
    if (design.version !== 1 || ![size.width, size.height].every(p => safeInt(p) && p > 0 && p <= 4096) || size.width * size.height > pixelBudget ||
        ![context.cssWidth, context.cssHeight].every(p => safeInt(p) && p > 0 && p <= 4096) ||
        !Number.isFinite(context.dpr) || context.dpr < 1 || context.dpr > 4 || context.scale !== 1 ||
        ![context.scrollX, context.scrollY].every(p => safeInt(p) && p >= 0) ||
        ![context.state, context.browser, context.fontRevision].every(x => typeof x === 'string' && x.trim().length > 0 && x.length <= 128) ||
        !digest(context.stabilizationDigest) || size.width !== Math.round(context.cssWidth * context.dpr) ||
        size.height !== Math.round(context.cssHeight * context.dpr) || !digest(independentDesignDigest) ||
        !design.regions.length || design.regions.length > 16)
        return denied();
    if (pixelRegionDesignDigest(design) !== independentDesignDigest)
        return denied();
    if (canonicalJson(actualContext) !== canonicalJson(context))
        return { status: 'indeterminate', reason: 'render-context-mismatch', regions: [] };
    if (!(reference instanceof Uint8Array) || !(actual instanceof Uint8Array) ||
        reference.byteLength !== size.width * size.height * 4 || actual.byteLength !== reference.byteLength)
        return denied();
    const ids = new Set(), frame = { x: 0, y: 0, width: size.width, height: size.height };
    let work = 0;
    const stats = design.regions.map(region => {
        if (!/^[a-z0-9][a-z0-9._-]{0,95}$/u.test(region.id) || ids.has(region.id) || !covers(frame, region.rect) ||
            !safeInt(region.maxChannelDelta) || region.maxChannelDelta < 0 || region.maxChannelDelta > 32 ||
            !Number.isFinite(region.maxDifferentRatio) || region.maxDifferentRatio < 0 || region.maxDifferentRatio > 0.1 ||
            region.exclusions.length > 8)
            return denied();
        ids.add(region.id);
        const { rect } = region, area = rect.width * rect.height;
        work += area;
        if (work > pixelBudget)
            return denied();
        let excluded = 0;
        const regions = [];
        for (const e of region.exclusions) {
            if (!covers(rect, e.rect) || typeof e.reason !== 'string' || e.reason.trim().length < 3 || e.reason.length > 160 ||
                regions.some(r => clashes(r, e.rect)))
                return denied();
            excluded += e.rect.width * e.rect.height;
            regions.push(e.rect);
        }
        // 显式排除必须提前钉扎且受比例上限；不得通过清空分母使差异看起来合规。
        if (excluded * 4 > area)
            return denied();
        let different = 0, minX = rect.width, minY = rect.height, maxX = -1, maxY = -1;
        for (let y = 0; y < rect.height; y++)
            for (let x = 0; x < rect.width; x++) {
                if (regions.some(r => point(x + rect.x, y + rect.y, r)))
                    continue;
                const i = ((y + rect.y) * size.width + x + rect.x) * 4;
                let delta = 0;
                for (let k = 0; k < 4; k++)
                    delta = Math.max(delta, Math.abs(reference[i + k] - actual[i + k]));
                if (delta <= region.maxChannelDelta)
                    continue;
                different++;
                minX = Math.min(minX, x);
                minY = Math.min(minY, y);
                maxX = Math.max(maxX, x);
                maxY = Math.max(maxY, y);
            }
        const comparable = area - excluded, ratio = different / comparable;
        return { id: region.id, rect, total: area, excluded, comparable, different, ratio, status: ratio <= region.maxDifferentRatio ? 'matched' : 'different',
            differenceBounds: different ? { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 } : null };
    });
    return { status: stats.some(r => r.status === 'different') ? 'different' : 'matched', regions: stats };
}
