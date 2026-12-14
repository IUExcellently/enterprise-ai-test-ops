import { digestTableBytes } from '../../core/table-intake/review.js';
import { decodePinnedReviewPng } from '../../core/ui-reference/png-review.js';
import { compareRasterReview, rasterReviewDigest } from '../../core/ui-reference/raster-review.js';
/**
 * 接收工作器已有的视口 PNG 和独立设计 RGBA。设计摘要须由调用方提前提供；
 * 不从实测图生成基准，不发起采集，不返回位图或正式证据。
 */
export function compareEfficientVisual(slot, designPin, referenceRgba, frame) {
    const metadata = { kind: 'engineering-visual', formalEvidenceCount: 0 };
    const unknown = (reason) => ({ ...metadata, status: 'indeterminate', reason, regions: [] });
    if (!slot || !frame || !Buffer.isBuffer(frame.png) || frame.png.length > 4 * 1024 * 1024 ||
        !(referenceRgba instanceof Uint8Array) || referenceRgba.length > 16_000_000)
        return unknown('invalid-input');
    try {
        if (rasterReviewDigest([slot]) !== designPin)
            return unknown('design-mismatch');
        const { width, height } = slot.design.size;
        const { cssWidth, cssHeight, dpr } = slot.design.context;
        if (frame.context.cssWidth !== cssWidth || frame.context.cssHeight !== cssHeight || frame.context.dpr !== dpr)
            return unknown('viewport-mismatch');
        const pngDigest = digestTableBytes(frame.png);
        const actual = decodePinnedReviewPng(frame.png, pngDigest, width, height);
        const [view] = compareRasterReview([slot], designPin, [{ id: slot.id, context: frame.context, environment: frame.environment,
                reference: referenceRgba, actual }]).views;
        if (!view || view.mask === null)
            return unknown(view?.reason ?? 'missing-frame');
        const regions = view.regions.map(region => {
            const b = region.differenceBounds;
            const rasterBounds = b ? { ...b, x: b.x + region.rect.x, y: b.y + region.rect.y } : null;
            const cssViewportBounds = rasterBounds ? { x: rasterBounds.x / dpr, y: rasterBounds.y / dpr,
                width: rasterBounds.width / dpr, height: rasterBounds.height / dpr } : null;
            return { ...region, rasterBounds, cssViewportBounds };
        });
        return { ...metadata, id: slot.id, designPin, pngDigest, status: view.status, reason: null, regions };
    }
    catch {
        return unknown('invalid-reference-or-frame');
    }
}
