import { closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { MAX_OUTLINE_BYTES, prepareDraft } from '../../core/drafting/index.js';
function guarded(p) {
    if (p.split(/[\\/]/).includes('..'))
        throw new Error('invalid-path');
    let d = dirname(resolve(p));
    for (;;) {
        if (!lstatSync(d).isDirectory())
            throw new Error('invalid-parent');
        const up = dirname(d);
        if (up === d)
            break;
        d = up;
    }
    return resolve(p);
}
export function readDraftInput(p, maxBytes) {
    const path = guarded(p);
    const before = lstatSync(path, { bigint: true });
    if (!before.isFile())
        throw new Error('invalid-outline');
    const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    try {
        const stat = fstatSync(fd, { bigint: true });
        const after = lstatSync(path, { bigint: true });
        if (!stat.isFile() || !after.isFile() || before.ino !== stat.ino || before.dev !== stat.dev || after.ino !== stat.ino || after.dev !== stat.dev || stat.size > maxBytes)
            throw new Error('invalid-outline');
        const buf = Buffer.alloc(maxBytes + 1);
        let n = 0;
        while (n < buf.length) {
            const count = readSync(fd, buf, n, buf.length - n, null);
            if (!count)
                break;
            n += count;
        }
        return buf.subarray(0, n);
    }
    finally {
        closeSync(fd);
    }
}
/** 只接受受信任父目录；独占预留防止两个本 CLI 实例同时发布。 */
export function publishDraftEntries(target, entries, dryRun) {
    const dst = guarded(target);
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(basename(dst)) || lstatSync(dst, { throwIfNoEntry: false }) !== undefined)
        throw new Error('invalid-target');
    if (dryRun)
        return;
    const tmp = mkdtempSync(join(dirname(dst), '.testops-draft-'));
    let reserved = false;
    try {
        for (const e of entries) {
            if (!/^[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*\.json$/u.test(e.path))
                throw new Error("invalid-draft-entry");
            const file = join(tmp, e.path);
            if (!existsSync(dirname(file)))
                mkdirSync(dirname(file), { mode: 0o700, recursive: true });
            writeFileSync(file, e.bytes, { flag: "wx", mode: 0o600 });
        }
        if (process.platform === 'win32') {
            // Directory.Move 同卷移动目录且无覆盖参数；已存在的目标（即使为空）也会失败。
            // 路径仅经独立环境字段传递，绝不拼入程序文本；不可用时失败关闭。
            const root = process.env.SystemRoot;
            if (!root || !isAbsolute(root))
                throw new Error('windows-publisher-unavailable');
            execFileSync(join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), [
                '-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand',
                Buffer.from("try { [System.IO.Directory]::Move($env:TESTOPS_DRAFT_FROM,$env:TESTOPS_DRAFT_TO); exit 0 } catch { exit 1 }", "utf16le").toString("base64"),
            ], { shell: false, windowsHide: true, timeout: 15000, stdio: 'ignore', env: { SystemRoot: root, WINDIR: root, TESTOPS_DRAFT_FROM: tmp, TESTOPS_DRAFT_TO: dst } });
        }
        else {
            mkdirSync(dst, { mode: 0o700 });
            reserved = true;
            renameSync(tmp, dst);
            reserved = false;
        }
    }
    finally {
        if (reserved)
            rmdirSync(dst);
        rmSync(tmp, { recursive: true, force: true });
    }
}
export function draftLocal(input, target, dryRun) {
    const { entries, summary } = prepareDraft(readDraftInput(input, MAX_OUTLINE_BYTES), new Date().toISOString());
    publishDraftEntries(target, entries, dryRun);
    return summary;
}
