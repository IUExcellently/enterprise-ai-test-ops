import { closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, readFileSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { hostname } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
const block = () => { throw Error('table-batch-session-unavailable'); };
const same = (a, b) => a.ino === b.ino && a.dev === b.dev;
/** 本机私有目录中对完整执行会话加锁。异常退出的会话不能被另一运行静默接管。 */
export async function withTableBatchSession(root, batchId, work) {
    const uid = process.getuid?.();
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/u.test(batchId) || uid === undefined ||
        !constants.O_NOFOLLOW || realpathSync.native(root) !== root)
        return block();
    const baseline = lstatSync(root);
    if (!baseline.isDirectory() || baseline.uid !== uid || (baseline.mode & 0o077) !== 0)
        return block();
    const parent = openSync(root, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    const file = join(root, '.table-batch-session-' + batchId);
    const token = JSON.stringify({ version: 1, host: hostname(), pid: process.pid, session: randomUUID() }) + '\n';
    try {
        if (!same(fstatSync(parent), baseline) || !same(lstatSync(root), baseline))
            return block();
        const fd = openSync(file, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
        let owned;
        try {
            owned = fstatSync(fd);
            writeFileSync(fd, token);
            fsyncSync(fd);
            fsyncSync(parent);
        }
        finally {
            closeSync(fd);
        }
        try {
            if (!same(lstatSync(root), baseline) || !same(lstatSync(file), owned))
                return block();
            return await work();
        }
        finally {
            const current = lstatSync(file);
            if (!same(lstatSync(root), baseline) || !same(current, owned) || current.nlink !== 1 || !current.isFile() ||
                current.uid !== uid || current.size !== Buffer.byteLength(token))
                block();
            const verify = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
            try {
                if (!same(fstatSync(verify), owned) || readFileSync(verify, 'utf8') !== token || !same(lstatSync(file), owned))
                    block();
                unlinkSync(file);
                fsyncSync(parent);
            }
            finally {
                closeSync(verify);
            }
        }
    }
    finally {
        closeSync(parent);
    }
}
