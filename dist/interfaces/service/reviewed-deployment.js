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
/** 部署方预先准备两个账户和三处独立目录。本检查仅核对现有 POSIX 元数据，不读取密钥，不改变系统。 */
export function inspectProvisionedDeployment(o) {
    const owners = [o.serviceUid, o.reviewerUid, o.clientUid], paths = [o.serviceRoot, o.reviewRoot, o.clientRoot];
    if (owners.some(v => !Number.isSafeInteger(v) || v < 1) || new Set(owners).size !== 3)
        throw Error('distinct-nonroot-uids-required');
    if (paths.some((p, i) => paths.some((q, j) => i !== j && (p === q || p.startsWith(q + '/')))))
        throw Error('separate-account-roots-required');
    const pathsVerified = paths.map((p, i) => {
        try {
            const st = lstatSync(p);
            return st.isDirectory() && realpathSync.native(p) === p && st.uid === owners[i] && (st.mode & 0o777) === 0o700;
        }
        catch {
            return false;
        }
    });
    return { version: 1, serviceRootVerified: pathsVerified[0], reviewRootVerified: pathsVerified[1], clientRootVerified: pathsVerified[2],
        status: pathsVerified.every(Boolean) ? 'directory-metadata-only' : 'blocked-missing-or-mismatched-provisioning',
        productionTrustEstablished: false, crossUidTransportVerified: false, changedSystem: false };
}
