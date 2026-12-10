import { constants, openSync, closeSync, readSync, fstatSync, lstatSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { makeBundle, readRequest } from '../../core/review-bundle/index.js';
import { MAX_OUTLINE_BYTES } from '../../core/drafting/index.js';
import { PLAN_MAX_BYTES } from '../../core/generation/plan.js';
import { ExitCode } from '../../shared/exit-codes.js';
export const REVIEW_BUNDLE_HELP = '用法：testops review-bundle review.json [--json]\n在合成项目目录内只读生成审核材料，不授权、不执行、不联网。\n';
export function readReviewFile(name, max) {
    const before = lstatSync(name);
    if (!before.isFile() || before.nlink !== 1 || before.size > max)
        throw new Error();
    const fd = openSync(name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const st = fstatSync(fd);
        if (st.dev !== before.dev || st.ino !== before.ino || !st.isFile() || st.nlink !== 1 || st.size > max)
            throw new Error();
        const b = Buffer.alloc(max + 1);
        let n = 0;
        while (n < b.length) {
            const count = readSync(fd, b, n, b.length - n, null);
            if (!count)
                break;
            n += count;
        }
        const after = fstatSync(fd);
        if (n > max || n !== st.size || after.size !== st.size || after.ctimeMs !== st.ctimeMs)
            throw new Error();
        return b.subarray(0, n);
    }
    finally {
        closeSync(fd);
    }
}
export const loadReviewFile = readReviewFile;
export function loadReviewBundle() {
    const m = readReviewFile('review.json', 4096);
    const req = readRequest(m);
    return makeBundle(m, readReviewFile('outline.json', MAX_OUTLINE_BYTES), req.mode === 'plan' ? readReviewFile('plan.json', PLAN_MAX_BYTES) : undefined, req.includeScript ? readReviewFile('generated.spec.ts', 65536) : undefined, req.includeRequirements ? readReviewFile('requirements.md', 128 * 1024) : undefined);
}
export function runReviewBundle(argv, io) {
    let a;
    try {
        a = parseArgs({ args: [...argv], allowPositionals: true, options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(REVIEW_BUNDLE_HELP);
        return ExitCode.Usage;
    }
    if (a.values.help) {
        io.stdout(REVIEW_BUNDLE_HELP);
        return ExitCode.Success;
    }
    if (a.positionals.length !== 1 || a.positionals[0] !== 'review.json') {
        io.stderr(REVIEW_BUNDLE_HELP);
        return ExitCode.Usage;
    }
    const emit = (obj) => io.stdout(JSON.stringify({ reportVersion: 1, ...obj }, null, a.values.json ? undefined : 2) + '\n');
    try {
        const b = loadReviewBundle();
        emit({ outcome: 'review-required', ...b });
        return ExitCode.Success;
    }
    catch {
        emit({ outcome: 'invalid-bundle' });
        return ExitCode.Failure;
    }
}
