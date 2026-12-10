import { parseArgs } from 'node:util';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { readEvidenceHold, registerEvidenceHold } from '../../adapters/fs-run-store/evidence-hold.js';
import { makeHoldRecord } from '../../core/evidence-budget/hold.js';
import { assess } from '../../core/assessment/model.js';
import { indexAssets } from '../../core/assets/index.js';
import { previewRetention } from '../../core/evidence-budget/retention.js';
import { ExitCode } from '../../shared/exit-codes.js';
const help = 'testops evidence-retention <run-dir> [--hold] [--json]\n只读核验本地证据并预演；--hold 只保护这次预览，不授权清理。\n';
const holdHelp = 'testops evidence-hold <run-dir> --reason triage|investigation|audit [--apply] [--json]\n默认预览；--apply 仅登记本地保护，不解锁、归档或删除。\n';
function loadVerifiedRun(dir) {
    const scan = scanAssetPath(dir);
    const assessment = assess(scan);
    if (!assessment.valid || !scan.inspectArtifact)
        throw new Error();
    // 使用同一快照的资产数据，不重新打开元数据形成不一致的证据清单。
    const { documents } = indexAssets({ mode: scan.mode, entries: scan.entries, issues: scan.issues, files: scan.files });
    const run = assessment.run;
    const items = documents.map(d => d.document).filter((d) => d.kind === 'Evidence' && d.run.id === run.id);
    return { assessment, binding: { runId: run.id, startedAt: run.startedAt, finishedAt: run.finishedAt, items } };
}
export function runEvidenceRetention(argv, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, options: { json: { type: 'boolean' }, hold: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(help);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(help);
        return ExitCode.Success;
    }
    const [dir, ...extra] = args.positionals;
    if (!dir || extra.length) {
        io.stderr(help);
        return ExitCode.Usage;
    }
    try {
        const { assessment: a, binding } = loadVerifiedRun(dir);
        let persistentHold = { status: 'not-recorded' };
        try {
            const record = readEvidenceHold(dir);
            if (record) {
                const expected = makeHoldRecord(binding, record.reason);
                persistentHold = record.runId === expected.runId && record.snapshotDigest === expected.snapshotDigest ?
                    { status: 'held', reason: record.reason } : { status: 'unverified' };
            }
        }
        catch {
            persistentHold = { status: 'unverified' };
        }
        const result = previewRetention({ ...binding,
            protectedRun: a.run.state !== 'completed' || a.gate.outcome !== 'passed' || a.rows.some(r => r.status !== 'Passed'),
            manualHold: args.values.hold === true, now: Date.now(), persistentHold });
        io.stdout(JSON.stringify(result, null, args.values.json ? undefined : 2) + '\n');
        return ExitCode.Success;
    }
    catch {
        io.stdout(JSON.stringify({ reportVersion: 1, mode: 'read-only-preview', outcome: 'run-unverified', dispositionAuthorized: false }) + '\n');
        return ExitCode.Failure;
    }
}
export function runEvidenceHold(argv, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, strict: true, options: {
                reason: { type: 'string' }, apply: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
            } });
    }
    catch {
        io.stderr(holdHelp);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(holdHelp);
        return ExitCode.Success;
    }
    const [dir, ...extra] = args.positionals, reason = args.values.reason;
    if (!dir || extra.length || (reason !== 'triage' && reason !== 'investigation' && reason !== 'audit')) {
        io.stderr(holdHelp);
        return ExitCode.Usage;
    }
    const apply = args.values.apply === true;
    const emit = (fields) => io.stdout(JSON.stringify({ reportVersion: 1, mode: apply ? 'local-hold-registration' : 'read-only-preview',
        dispositionAuthorized: false, ...fields }, null, args.values.json ? undefined : 2) + '\n');
    let record;
    try {
        const { binding } = loadVerifiedRun(dir);
        if (!binding.items.length)
            throw new Error();
        record = makeHoldRecord(binding, reason);
    }
    catch {
        emit({ outcome: 'run-unverified' });
        return ExitCode.Failure;
    }
    try {
        const existing = readEvidenceHold(dir);
        if (existing && (existing.runId !== record.runId || existing.snapshotDigest !== record.snapshotDigest || existing.reason !== record.reason)) {
            emit({ outcome: 'hold-conflict', runId: record.runId });
            return ExitCode.Failure;
        }
        const outcome = apply ? registerEvidenceHold(dir, record) : existing ? 'already-held' : 'review-only';
        emit({ outcome, runId: record.runId, snapshotDigest: record.snapshotDigest, reason: record.reason });
        return ExitCode.Success;
    }
    catch {
        emit({ outcome: 'lock-unverified', runId: record.runId });
        return ExitCode.Failure;
    }
}
