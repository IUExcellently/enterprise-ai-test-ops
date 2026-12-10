import { parseArgs } from 'node:util';
import { executeApiPlan } from '../../adapters/http-api/index.js';
import { reviewApiPlan } from '../../core/generation/api-plan.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
const HELP = '用法：testops api-plan <plan.json> --preview | --approved-sha256 <digest>\n'
    + '实验性合成 API 计划：仅 IPv4 环回 GET，必须先由操作者确认计划和目标。'
    + '摘要不是身份认证，不产生正式运行或质量门禁。\n';
export async function runApiPlan(argv, io, signal) {
    let parsed;
    try {
        parsed = parseArgs({
            args: [...argv], allowPositionals: true, strict: true,
            options: { preview: { type: 'boolean' }, 'approved-sha256': { type: 'string' }, help: { type: 'boolean', short: 'h' } },
        });
    }
    catch {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    if (parsed.values.help) {
        io.stdout(HELP);
        return ExitCode.Success;
    }
    const file = parsed.positionals[0];
    const preview = parsed.values.preview === true;
    const approved = parsed.values['approved-sha256'];
    if (!file || parsed.positionals.length !== 1 || preview === (approved !== undefined) ||
        (approved !== undefined && !/^[a-f0-9]{64}$/.test(approved))) {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    const write = (result) => io.stdout(JSON.stringify({ reportVersion: 1, ...result }) + '\n');
    let reviewed;
    try {
        reviewed = reviewApiPlan(loadReviewFile(file, 32 * 1024));
    }
    catch {
        write({ outcome: 'invalid-plan', executed: false, qualityGate: 'not-assessed' });
        return ExitCode.Failure;
    }
    if (preview) {
        write({ outcome: 'review-required', executed: false, qualityGate: 'not-assessed', sha256: reviewed.sha256,
            target: reviewed.plan.target, steps: reviewed.plan.steps.map(({ id, path, expect }) => ({ id, path,
                method: 'GET', expectedStatus: expect.status, assertsJsonField: expect.json !== undefined })) });
        return ExitCode.Success;
    }
    if (reviewed.sha256 !== approved || signal?.aborted) {
        write({ outcome: signal?.aborted ? 'cancelled' : 'digest-mismatch', executed: false, qualityGate: 'not-assessed' });
        return ExitCode.Failure;
    }
    try {
        const result = await executeApiPlan(reviewed, signal);
        write({ ...result, executed: true, qualityGate: 'not-assessed' });
        return result.outcome === 'passed' ? ExitCode.Success : ExitCode.Failure;
    }
    catch {
        write({ outcome: 'error', executed: true, qualityGate: 'not-assessed' });
        return ExitCode.Failure;
    }
}
