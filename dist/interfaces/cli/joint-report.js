import { verify } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { explicitScopePublicTrust } from '../../core/project-scope-review/detached.js';
import { prepareJointEvidenceReport, renderJointEvidenceReport } from '../../core/ui-reference/joint-report.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
const HELP = '用法：testops joint-report prepare|render <业务批次快照> <UI工程报告> --native-digest <固定摘要> --ui-digest <固定摘要> --reviewer <独立审核人>\nrender 还需要 --public-key <独立公钥> --signature <Base64> [--format json|html|csv|xlsx] [--out <新文件>]。只读关联不同证据，不授予或重算任何门禁。\n';
export function runJointReport(args, io) {
    const usage = () => { io.stderr(HELP); return ExitCode.Usage; };
    let a;
    try {
        a = parseArgs({ args: [...args], allowPositionals: true, options: { help: { type: 'boolean', short: 'h' }, 'native-digest': { type: 'string' }, 'ui-digest': { type: 'string' }, reviewer: { type: 'string' }, 'public-key': { type: 'string' }, signature: { type: 'string' }, format: { type: 'string' }, out: { type: 'string' } } });
    }
    catch {
        return usage();
    }
    if (a.values.help) {
        io.stdout(HELP);
        return ExitCode.Success;
    }
    const [op, native, ui] = a.positionals, v = a.values, reviewerId = v.reviewer, format = v.format ?? 'json';
    if (a.positionals.length !== 3 || !native || !ui || !v['native-digest'] || !v['ui-digest'] || !reviewerId || !['prepare', 'render'].includes(op ?? '') ||
        (op === 'prepare' && (v.signature || v['public-key'] || v.format || v.out)) ||
        (op === 'render' && (!v.signature || !v['public-key'] || !['json', 'csv', 'html', 'xlsx'].includes(format) || format === 'xlsx' && !v.out)))
        return usage();
    try {
        const prepared = prepareJointEvidenceReport(loadReviewFile(native, 1024 * 1024), loadReviewFile(ui, 2 * 1024 * 1024), { nativeDigest: v['native-digest'], uiDigest: v['ui-digest'], reviewerId });
        if (op === 'prepare') {
            io.stdout(JSON.stringify({ link: prepared.report.link, signingBytesBase64: prepared.signingBytes.toString('base64'), formalAuthorization: false }) + '\n');
            return ExitCode.Success;
        }
        const { key } = explicitScopePublicTrust({ reviewerId, publicKeyPem: loadReviewFile(v['public-key'], 1024).toString('utf8') });
        const sig = Buffer.from(v.signature, 'base64');
        if (sig.length !== 64 || sig.toString('base64') !== v.signature || !verify(null, prepared.signingBytes, key, sig))
            throw Error('bad-link-signature');
        const bytes = renderJointEvidenceReport(prepared.report, format);
        if (v.out)
            writeFileSync(v.out, bytes, { flag: 'wx', mode: 0o600 });
        else
            io.stdout(bytes.toString('utf8'));
        return ExitCode.Success;
    }
    catch {
        io.stderr('证据摘要、结构、独立审核或输出路径未通过核验；没有改动原始报告。\n');
        return ExitCode.Failure;
    }
}
