import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { canonicalJson } from '../../core/assets/index.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile, loadReviewBundle } from './review-bundle.js';
const HELP = '用法：testops task-snapshot prepare|resume [--json]\n在当前独立合成目录创建或核对 task-snapshot.json。必须显式绑定 requirements.md；不批准、不执行。\n';
const NAME = 'task-snapshot.json';
function current() {
    const b = loadReviewBundle();
    if (!b.files.some(f => f.name === 'requirements.md'))
        throw new Error();
    return { snapshotVersion: 1, stage: 'awaiting-human-review', source: 'requirements.md', draft: 'outline.json',
        nextAction: 'inspect-local-sources-and-assertions', limitations: ['single-synthetic-case', 'no-execution-authorization', 'no-authenticated-history'], bundle: b };
}
export function runTaskSnapshot(argv, io) {
    let a;
    try {
        a = parseArgs({ args: [...argv], allowPositionals: true, options: { json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    if (a.values.help) {
        io.stdout(HELP);
        return ExitCode.Success;
    }
    const [op] = a.positionals;
    if (a.positionals.length !== 1 || (op !== 'prepare' && op !== 'resume')) {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    const emit = (v) => io.stdout(JSON.stringify({ reportVersion: 1, ...v }, null, a.values.json ? undefined : 2) + '\n');
    let record;
    try {
        record = current();
    }
    catch {
        emit({ outcome: 'source-unavailable-or-invalid' });
        return ExitCode.Failure;
    }
    const expected = Buffer.from(canonicalJson(record) + '\n');
    if (op === 'prepare') {
        try {
            writeFileSync(NAME, expected, { flag: 'wx', mode: 0o600 });
        }
        catch {
            emit({ outcome: 'snapshot-not-created' });
            return ExitCode.Failure;
        }
    }
    else {
        let saved;
        try {
            saved = loadReviewFile(NAME, 16384);
        }
        catch {
            emit({ outcome: 'snapshot-unavailable' });
            return ExitCode.Failure;
        }
        // 不解释导入状态；只有按当前源文件完整重建后的固定检查点才能恢复待审上下文。
        if (!expected.equals(saved)) {
            emit({ outcome: 'snapshot-mismatch' });
            return ExitCode.Failure;
        }
    }
    emit({ outcome: op === 'prepare' ? 'checkpoint-created' : 'review-context-restored', checkpoint: NAME, ...record });
    return ExitCode.Success;
}
