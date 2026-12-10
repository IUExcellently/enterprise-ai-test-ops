import { closeSync, constants, fsyncSync, lstatSync, openSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
/**
 * 执行编排的本机一次性防重放原语。不能验证审批来源，永远不自动回收标记；仅可用于可信编排者已确认的轮次。
 * 先在仅所有者可访问的目录独占落盘，再允许调用侧考虑启动。中断留下的空标记同样阻止重放。
 */
export function reserveWebRoundConsumption(root, roundKey, executionDigest) {
    if (!(/^[a-z0-9]{20,64}-r[1-3]$/u.test(roundKey) || /^scenario[a-z0-9]{20,48}-r4$/u.test(roundKey)) || !/^sha256:[0-9a-f]{64}$/u.test(executionDigest))
        throw new Error('invalid-round-binding');
    const dir = resolve(root);
    if (!process.getuid || !constants.O_NOFOLLOW || realpathSync.native(dir) !== dir)
        throw new Error('unverified-consumption-directory');
    const baseline = lstatSync(dir, { bigint: true });
    if (!baseline.isDirectory() || baseline.uid !== BigInt(process.getuid()) || (baseline.mode & 63n) !== 0n)
        throw new Error('unverified-consumption-directory');
    const fd = openSync(join(dir, roundKey), constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
        writeFileSync(fd, JSON.stringify({ version: 1, roundKey, executionDigest }) + '\n');
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
    const parent = openSync(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
        const after = lstatSync(dir, { bigint: true });
        if (after.ino !== baseline.ino || after.dev !== baseline.dev || after.uid !== baseline.uid || after.mode !== baseline.mode)
            throw new Error('unverified-consumption-directory');
        fsyncSync(parent);
    }
    finally {
        closeSync(parent);
    }
}
