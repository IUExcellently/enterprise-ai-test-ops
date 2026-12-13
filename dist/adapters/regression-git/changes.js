import { spawnSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { commitId, safeRelative } from '../../core/assessment/change-impact.js';
export function readCommitChanges(root, base, target) {
    if (!commitId(base) || !commitId(target) || base === target || base.length !== target.length)
        throw new Error('invalid-revisions');
    const cwd = realpathSync(root);
    const git = localGitReader(cwd);
    if (resolve(git(['rev-parse', '--show-toplevel']).trimEnd()) !== cwd)
        throw new Error('repository-root-required');
    for (const oid of [base, target])
        if (git(['cat-file', '-t', oid]).trim() !== 'commit')
            throw new Error('commit-required');
    const body = git(['diff', '--name-status', '-z', '--no-ext-diff', '--no-textconv', '--ignore-submodules=none', '--find-renames=70%', '-l512', base, target, '--']);
    const tokens = body.split('\0');
    if (tokens.pop() !== '')
        throw new Error('invalid-git-list');
    const changes = [];
    for (let i = 0; i < tokens.length;) {
        const flag = tokens[i++], first = tokens[i++];
        if (changes.length >= 4096 || !safeRelative(first))
            throw new Error('unsupported-or-excessive-git-list');
        if (/^R(?:100|[7-9][0-9])$/u.test(flag)) {
            const next = tokens[i++];
            if (!safeRelative(next))
                throw new Error('invalid-rename');
            changes.push({ status: 'R', previous: first, path: next });
        }
        else if (flag === 'M' || flag === 'D' || flag === 'A' || flag === 'T')
            changes.push({ status: flag, path: first });
        else
            throw new Error('unsupported-status');
    }
    return { base, target, changes };
}
/** 固定 Git 可执行路径和离线环境；不加载工作树内容。 */
function localGitReader(cwd) {
    return (args) => {
        const proc = spawnSync('git', ['--no-pager', '--no-replace-objects', '--literal-pathspecs', '-c', 'core.fsmonitor=false', '-c', 'protocol.allow=never', ...args], {
            cwd, shell: false, timeout: 8000, maxBuffer: 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'],
            env: { PATH: process.platform === 'win32' ? process.env.PATH : '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
                GIT_ALLOW_PROTOCOL: '', GIT_NO_LAZY_FETCH: '1', GIT_OPTIONAL_LOCKS: '0', GIT_TERMINAL_PROMPT: '0', LC_ALL: 'C' }
        });
        if (proc.status !== 0 || proc.error)
            throw new Error('local-git-read-failed');
        return new TextDecoder('utf-8', { fatal: true }).decode(proc.stdout);
    };
}
/** 只读取显式批准路径在不可变提交内的普通源码 blob；先核验文件模式和容量。 */
export function readPinnedSourceBlob(root, target, path, budget) {
    if (!commitId(target) || !safeRelative(path) || !(/\.(?:js|ts|mts|mjs)$/.test(path)) || !Number.isInteger(budget) || budget < 0 || budget > 96 * 1024)
        throw new Error('invalid-selection');
    const cwd = realpathSync(root), git = localGitReader(cwd);
    const m = /^(100644|100755) blob ([a-f0-9]{40,64})\s+(\d+)\t([^\0]+)\0$/u.exec(git(['ls-tree', '-lz', target, '--', path]));
    if (!m || m[4] !== path || Number(m[3]) > budget)
        throw new Error('invalid-source-blob');
    const text = git(['cat-file', 'blob', m[2]]);
    if (Buffer.byteLength(text) !== Number(m[3]))
        throw new Error('source-length-mismatch');
    return { oid: m[2], text };
}
