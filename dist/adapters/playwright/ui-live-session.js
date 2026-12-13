import { observeOwnedPersonnelMetrics } from './formal-ui-metrics.js';
/** 只在已获准、仍存活的工作器回调内借用同一个页面；不打开浏览器，不提供重试入口。 */
export async function observeLiveUiSession(page, signal, boundary, input) {
    signal.throwIfAborted();
    boundary();
    const ctx = page.context(), browser = ctx.browser(), frame = page.mainFrame();
    let changed = false;
    const invalidate = () => { changed = true; };
    const guard = () => {
        signal.throwIfAborted();
        boundary();
        const pages = ctx.pages(), frames = page.frames();
        if (changed || !browser?.isConnected() || page.isClosed() || ctx.browser() !== browser || page.context() !== ctx ||
            pages.length !== 1 || pages[0] !== page || frames.length !== 1 || frames[0] !== frame || page.mainFrame() !== frame)
            throw Error('formal-ui-live-session-drift');
    };
    // 即使重新导航到相同 URL，或瞬时弹窗已自行关闭，也不能混用先后两个渲染状态。
    page.on('framenavigated', invalidate);
    page.on('frameattached', invalidate);
    ctx.on('page', invalidate);
    try {
        return await observeOwnedPersonnelMetrics(page, input, guard);
    }
    finally {
        page.off('framenavigated', invalidate);
        page.off('frameattached', invalidate);
        ctx.off('page', invalidate);
    }
}
