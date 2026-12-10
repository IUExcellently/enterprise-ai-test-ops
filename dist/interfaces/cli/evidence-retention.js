import { parseArgs } from 'node:util';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assess } from '../../core/assessment/model.js';
import { indexAssets } from '../../core/assets/index.js';
import { previewRetention } from '../../core/evidence-budget/retention.js';
import { ExitCode } from '../../shared/exit-codes.js';
const help = 'testops evidence-retention <run-dir> [--hold] [--json]\n只读核验本地证据并预演；不登记持久锁，不授权清理。\n';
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
        const scan = scanAssetPath(dir);
        const a = assess(scan);
        if (!a.valid || !scan.inspectArtifact)
            throw new Error();
        // 复用同一次扫描的元数据字节；上一步已检查实际附件，不重新打开元数据文件。
        const { documents } = indexAssets({ mode: scan.mode, entries: scan.entries, issues: scan.issues, files: scan.files });
        const items = documents.map(d => d.document).filter((d) => d.kind === 'Evidence' && d.run.id === a.run.id);
        const result = previewRetention({ runId: a.run.id, startedAt: a.run.startedAt, finishedAt: a.run.finishedAt,
            protectedRun: a.run.state !== 'completed' || a.gate.outcome !== 'passed' || a.rows.some(r => r.status !== 'Passed'),
            manualHold: args.values.hold === true, now: Date.now(), items });
        io.stdout(JSON.stringify(result, null, args.values.json ? undefined : 2) + '\n');
        return ExitCode.Success;
    }
    catch {
        io.stdout(JSON.stringify({ reportVersion: 1, mode: 'read-only-preview', outcome: 'run-unverified', dispositionAuthorized: false }) + '\n');
        return ExitCode.Failure;
    }
}
