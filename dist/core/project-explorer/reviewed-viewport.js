/** 尺寸由第一方目录指定，计划不得传入任意浏览器尺寸。 */
export function resolveReviewedViewport(id, target, version) {
    if (id === 'desktop-1280x720')
        return { width: 1280, height: 720, dpr: 1 };
    if (target === 'synthetic-personnel-search' && version === 6) {
        if (id === 'desktop')
            return { width: 1440, height: 900, dpr: 1 };
        if (id === 'tablet')
            return { width: 768, height: 1024, dpr: 1 };
        if (id === 'mobile')
            return { width: 390, height: 844, dpr: 1 };
    }
    throw Error('reviewed-viewport-scope');
}
