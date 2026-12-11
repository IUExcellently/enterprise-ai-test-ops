import { createHash } from 'node:crypto';
import { closeSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { join, sep } from 'node:path';
const CHUNK = 1024 * 1024;
/**
 * 计算文件的大小与 SHA-256，流式读取，不把整个文件读入内存。
 * 证据能力写入证据后也用它复核，保证"写入时的摘要"与"校验时的摘要"使用同一种算法。
 */
export function hashFile(absolute) {
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(CHUNK);
    const fd = openSync(absolute, 'r');
    let size = 0;
    try {
        for (;;) {
            const n = readSync(fd, buffer, 0, CHUNK, null);
            if (n === 0)
                break;
            hash.update(buffer.subarray(0, n));
            size += n;
        }
    }
    finally {
        closeSync(fd);
    }
    return { size, digest: `sha256:${hash.digest('hex')}` };
}
/**
 * 证据文件检查器（asset-validation "证据文件完整性"）。只读：
 * - 证据本身是符号链接或不是普通文件时判为不合法，不读取链接目标；
 * - 解析真实路径后必须仍在运行目录内，防止借助中间目录的符号链接读取运行目录外的文件。
 */
export function createArtifactInspector(root) {
    return (runDir, location, maxBytes) => {
        const runAbs = join(root, ...runDir.split('/').filter(Boolean));
        const abs = join(runAbs, ...location.split('/'));
        let stats;
        try {
            stats = lstatSync(abs);
        }
        catch {
            return { status: 'missing' };
        }
        if (stats.isSymbolicLink())
            return { status: 'invalid', reason: '是符号链接' };
        if (maxBytes !== undefined && (!Number.isSafeInteger(maxBytes) || maxBytes < 0 || stats.size > maxBytes || stats.nlink !== 1))
            return { status: 'invalid', reason: '超过白名单上限或不是独立文件' };
        if (!stats.isFile())
            return { status: 'invalid', reason: '不是普通文件' };
        try {
            const realRun = realpathSync(runAbs);
            if (!realpathSync(abs).startsWith(realRun + sep))
                return { status: 'invalid', reason: '位于运行目录之外' };
            return { status: 'file', ...hashFile(abs) };
        }
        catch {
            return { status: 'invalid', reason: '无法读取' };
        }
    };
}
