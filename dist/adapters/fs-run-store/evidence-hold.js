import { randomUUID } from 'node:crypto';
import { closeSync, constants, fstatSync, fsyncSync, linkSync, lstatSync, openSync, readSync, realpathSync, unlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { HOLD_MAX_BYTES, parseHoldRecord } from '../../core/evidence-budget/hold.js';
const name = '.testops-evidence-hold';
const unsafe = () => { throw Error('证据锁定记录或运行目录不安全，已拒绝操作。'); };
const code = (e, value) => e?.code === value;
const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
function directory(input) {
    const dir = resolve(input);
    if (typeof process.getuid !== 'function' || !constants.O_NOFOLLOW || realpathSync.native(dir) !== dir)
        return unsafe();
    const st = lstatSync(dir, { bigint: true });
    if (!st.isDirectory() || st.uid !== BigInt(process.getuid()) || (st.mode & 18n) !== 0n)
        return unsafe();
    return { dir, check() { const now = lstatSync(dir, { bigint: true }); if (!same(st, now) || realpathSync.native(dir) !== dir || now.mode !== st.mode || now.uid !== st.uid)
            unsafe(); } };
}
export function readEvidenceHold(runDir) {
    const base = directory(runDir), file = join(base.dir, name);
    let initial;
    try {
        initial = lstatSync(file, { bigint: true });
    }
    catch (e) {
        if (!code(e, 'ENOENT'))
            throw e;
        base.check();
        return null;
    }
    if (!initial.isFile())
        return unsafe();
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const st = fstatSync(fd, { bigint: true });
        if (!same(st, initial) || !st.isFile() || st.nlink !== 1n || st.uid !== BigInt(process.getuid()) || (st.mode & 127n) !== 0n || st.size > BigInt(HOLD_MAX_BYTES))
            return unsafe();
        const data = Buffer.alloc(HOLD_MAX_BYTES + 1);
        let n = 0;
        while (n < data.length) {
            const count = readSync(fd, data, n, data.length - n, null);
            if (!count)
                break;
            n += count;
        }
        const after = lstatSync(file, { bigint: true });
        base.check();
        if (!same(after, st) || after.ctimeNs !== st.ctimeNs || BigInt(n) !== st.size || n > HOLD_MAX_BYTES)
            return unsafe();
        return parseHoldRecord(data.subarray(0, n));
    }
    finally {
        closeSync(fd);
    }
}
export function registerEvidenceHold(runDir, record) {
    const value = parseHoldRecord(Buffer.from(JSON.stringify(record))), base = directory(runDir);
    const matches = (existing) => {
        if (existing.runId !== value.runId || existing.reason !== value.reason || existing.snapshotDigest !== value.snapshotDigest)
            throw Error('已有不同的证据锁定记录，未作修改。');
        return 'already-held';
    };
    const existing = readEvidenceHold(base.dir);
    if (existing)
        return matches(existing);
    const tmp = join(base.dir, name + '.' + randomUUID()), target = join(base.dir, name);
    const payload = Buffer.from(JSON.stringify(value) + '\n');
    if (payload.length > HOLD_MAX_BYTES)
        return unsafe();
    base.check();
    const fd = openSync(tmp, constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW, 0o600);
    try {
        const own = fstatSync(fd, { bigint: true });
        try {
            writeFileSync(fd, payload);
            fsyncSync(fd);
            base.check();
            const source = lstatSync(tmp, { bigint: true });
            if (!same(own, source) || source.nlink !== 1n || source.mode !== own.mode)
                return unsafe();
            try {
                linkSync(tmp, target);
            }
            catch (e) {
                if (!code(e, 'EEXIST'))
                    throw e;
                const winner = readEvidenceHold(base.dir);
                if (!winner)
                    return unsafe();
                return matches(winner);
            }
        }
        finally {
            base.check();
            if (!same(own, lstatSync(tmp, { bigint: true })))
                unsafe();
            unlinkSync(tmp);
        }
    }
    finally {
        closeSync(fd);
    }
    // 固化目录项；不支持目录同步或硬链接的卷不报告成功。
    const dirFd = openSync(base.dir, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY);
    try {
        fsyncSync(dirFd);
    }
    finally {
        closeSync(dirFd);
    }
    const stored = readEvidenceHold(base.dir);
    if (!stored)
        return unsafe();
    matches(stored);
    return 'created';
}
