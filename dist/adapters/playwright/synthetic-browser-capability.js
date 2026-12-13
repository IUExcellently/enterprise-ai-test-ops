import { inspectReviewedDispatchExecutor } from './reviewed-dispatch-executor.js';
const limits = () => ({
    directHttp: { status: 'blocked', reason: 'no-verified-browser-egress-and-filesystem-boundary' },
    independentRuntimeAccount: 'not-verified',
    productionIsolation: 'not-verified',
    browserStarted: false, networkRequests: 0, executionAuthorized: false,
});
/** 固定的本地只读检查。不接受目标、浏览器路径或凭据；组件能读出不等于浏览器已运行或出口已隔离。 */
export async function inspectSyntheticBrowserCapability() {
    const common = { kind: 'synthetic-browser-capability', version: 1, ...limits() };
    if (process.platform !== 'darwin')
        return { ...common, componentInventory: { status: 'unsupported-platform' } };
    try {
        const { manifest, executorDigest } = await inspectReviewedDispatchExecutor('normal');
        // 目录名和错误文本可能包含本地信息。只公开经校验的版本和聚合摘要，不回传路径或原始错误。
        if (!/^\d{1,4}(\.\d{1,6}){3}$/u.test(manifest.chromeVersion) || !/^sha256:[0-9a-f]{64}$/u.test(executorDigest))
            throw Error('invalid-component-identity');
        return { ...common, componentInventory: { status: 'bytes-read', assetKind: manifest.assetKind,
                chromeVersion: manifest.chromeVersion, componentCount: manifest.components.length, executorDigest } };
    }
    catch {
        return { ...common, componentInventory: { status: 'unavailable' } };
    }
}
