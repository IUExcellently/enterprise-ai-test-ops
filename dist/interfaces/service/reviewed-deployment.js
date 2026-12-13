import { lstatSync, realpathSync } from 'node:fs';
/** 只读部署预检。目录即使合格，也不证明审核根、启动程序和服务端已经独立部署。 */
export function inspectDeploymentBoundary({ serviceDirectory, clientUid }) {
    if (!Number.isSafeInteger(clientUid) || clientUid < 0)
        throw Error('invalid-client-uid');
    const s = lstatSync(serviceDirectory), runtimeUid = process.getuid?.() ?? null;
    const privateOwned = s.isDirectory() && realpathSync.native(serviceDirectory) === serviceDirectory &&
        (s.mode & 0o777) === 0o700 && runtimeUid !== null && s.uid === runtimeUid;
    return { privateOwned, runtimeUid, declaredClientUid: clientUid, distinctDeclaredUid: runtimeUid !== null && runtimeUid !== clientUid,
        status: 'blocked-unverified-cross-account-deployment', productionTrustEstablished: false, changedSystem: false };
}
