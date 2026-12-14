// 仅供已获准的专用 CDP 会话。宿主决定启用哪些域，按导航重新订阅并负责销毁会话。
// 不保留原始事件，仅统计订阅窗口内见到的事件，不代表页面总量或请求成功。
export function observeRuntimeCensus(session) {
    const counts = { scripts: 0, stylesheets: 0, requests: 0, responses: 0 };
    let sourceMapCount = 0, closed = false, overflow = false;
    const resources = [];
    function increment(key) {
        if (counts[key] >= 1_000_000)
            overflow = true;
        else
            counts[key]++;
    }
    function script(event) {
        increment('scripts');
        if (event.sourceMapURL) {
            if (sourceMapCount >= 512)
                overflow = true;
            else
                sourceMapCount++;
        }
    }
    function style() { increment('stylesheets'); }
    function request() { increment('requests'); }
    function response(event) {
        increment('responses');
        if (resources.length >= 512)
            overflow = true;
        else
            resources.push(['Script', 'Stylesheet', 'Document', 'Image', 'Font', 'Fetch', 'XHR'].includes(event.type) ? event.type : 'Other');
    }
    session.on('Debugger.scriptParsed', script);
    session.on('CSS.styleSheetAdded', style);
    session.on('Network.requestWillBeSent', request);
    session.on('Network.responseReceived', response);
    return {
        snapshot(axNodes) {
            if (closed || overflow || !Number.isSafeInteger(axNodes) || axNodes < 0 || axNodes > 1_000_000)
                throw Error('runtime-census-unavailable');
            return { census: { ...counts, axNodes }, resources: [...resources], sourceMapCount };
        },
        dispose() {
            closed = true;
            session.off('Debugger.scriptParsed', script);
            session.off('CSS.styleSheetAdded', style);
            session.off('Network.requestWillBeSent', request);
            session.off('Network.responseReceived', response);
        }
    };
}
