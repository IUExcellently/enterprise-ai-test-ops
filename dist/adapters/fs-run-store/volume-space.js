// 仅读取可用块，不预留、不创建、不开启配额。
import { lstatSync, statfsSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
const minimumBytes = (1024n + 512n) * 1024n * 1024n;
export function availableBytes(path) {
    let dir = path;
    for (;;) {
        try {
            lstatSync(dir);
            break;
        }
        catch (error) {
            const parent = dirname(dir);
            if (error.code !== 'ENOENT' || parent === dir)
                throw error;
            dir = parent;
        }
    }
    if (!statSync(dir).isDirectory())
        throw new Error('空间检查目标不是目录');
    const { bavail, bsize } = statfsSync(dir, { bigint: true });
    if (bavail < 0n || bsize <= 0n)
        throw new Error('空间统计不可用');
    return bavail * bsize;
}
export function checkRunSpace(temp, runs, probe = availableBytes) {
    for (const [label, path] of [['临时', temp], ['运行', runs]]) {
        try {
            const bytes = probe(path);
            if (bytes < 0n)
                throw new Error('空间统计不可用');
            if (bytes < minimumBytes)
                return label + '目录所在卷可用空间不足 1536 MiB（512 MiB 启动预算及 1 GiB 保底），已拒绝启动。';
        }
        catch {
            return label + '目录所在卷可用空间无法核实，已拒绝启动。';
        }
    }
}
