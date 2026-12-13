import { constants } from 'node:fs';
import { lstat, open, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { stageEEngineeringConsumptionKey } from '../../core/project-scope-review/stage-e-approval.js';
/** 仅限受信操作者预置的本机 POSIX 私有账本。不能防御同 UID 改写或删除，不派发运行。 */
export async function consumeStageEEngineeringPermit(directory, permit, now = Date.now()) {
    const key = stageEEngineeringConsumptionKey(permit, now);
    if (typeof process.getuid !== 'function' || !isAbsolute(directory) || resolve(directory) !== directory ||
        await realpath(directory) !== directory)
        throw Error('stage-e-ledger-path');
    const dir = await lstat(directory);
    if (!dir.isDirectory() || dir.uid !== process.getuid() || (dir.mode & 0o777) !== 0o700)
        throw Error('stage-e-ledger-private');
    const handle = await open(directory, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
        const current = await handle.stat();
        if (dir.dev !== current.dev || dir.ino !== current.ino)
            throw Error('stage-e-ledger-changed');
        const record = await open(join(directory, key + '.json'), constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW | constants.O_WRONLY, 0o600);
        // 中断或写入失败后也保留预约，遇已存在一律阻断，绝不重放。
        try {
            await record.writeFile(JSON.stringify({ version: 1, approvalDigest: permit.approvalDigest, permitDigest: permit.permitDigest,
                consumedAtMs: now, executionAuthorized: false, executed: false }) + '\n');
            await record.sync();
        }
        finally {
            await record.close();
        }
        await handle.sync();
        const end = await stat(directory);
        if (end.dev !== dir.dev || end.ino !== dir.ino)
            throw Error('stage-e-ledger-changed');
        return { consumed: true, executionAuthorized: false, evidenceAuthorized: false, executed: false, productionTrustEstablished: false };
    }
    finally {
        await handle.close();
    }
}
