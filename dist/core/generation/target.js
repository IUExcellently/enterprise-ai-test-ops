/** 不接受 DNS、查询、路径编码、规范化变体、默认端口或低端口。 */
export function syntheticTarget(raw) {
    if (raw.length > 180 || !/^http:\/\/127\.0\.0\.1:[1-9][0-9]{3,4}\/(?:[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)?$/.test(raw))
        throw new Error('invalid-target');
    const u = new URL(raw);
    if (u.href !== raw || Number(u.port) < 1024)
        throw new Error('invalid-target');
    return u.href;
}
