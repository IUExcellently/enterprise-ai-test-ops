import { closeSync, constants, fstatSync, openSync, readSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { PLAN_MAX_BYTES, reviewPlan } from '../../core/generation/plan.js';
import { exercisePlan } from '../../adapters/playwright/functional-plan.js';
import { ExitCode } from '../../shared/exit-codes.js';
export const PLAN_HELP = '用法：testops plan <plan.json> (--preview | --approved-sha256 <人工审核后的摘要>) [--target http://127.0.0.1:<端口>/<路径>] [--json]\n仅内置表单或显式同意合成协议的本机应用；不连接业务站点。\n';
function load(file, target) {
    const fd = openSync(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const stat = fstatSync(fd);
        if (!stat.isFile() || stat.size > PLAN_MAX_BYTES)
            throw new Error('invalid-plan');
        const buf = Buffer.alloc(PLAN_MAX_BYTES + 1);
        let n = 0;
        while (n < buf.length) {
            const count = readSync(fd, buf, n, buf.length - n, null);
            if (!count)
                break;
            n += count;
        }
        return reviewPlan(buf.subarray(0, n), target);
    }
    finally {
        closeSync(fd);
    }
}
export async function runPlan(argv, _ctx, io) {
    let args;
    try {
        args = parseArgs({ args: [...argv], allowPositionals: true, options: { target: { type: 'string' }, preview: { type: 'boolean' }, 'approved-sha256': { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
    }
    catch {
        io.stderr(PLAN_HELP);
        return ExitCode.Usage;
    }
    if (args.values.help) {
        io.stdout(PLAN_HELP);
        return ExitCode.Success;
    }
    const [file] = args.positionals;
    const approved = args.values['approved-sha256'];
    if (!file || args.positionals.length !== 1 || !!args.values.preview === (approved !== undefined)) {
        io.stderr(PLAN_HELP);
        return ExitCode.Usage;
    }
    const emit = (v) => io.stdout(JSON.stringify({ reportVersion: 1, ...v }, null, args.values.json ? undefined : 2) + '\n');
    let reviewed;
    try {
        reviewed = load(file, args.values.target);
    }
    catch {
        emit({ outcome: 'invalid-plan' });
        return ExitCode.Failure;
    }
    if (args.values.preview) {
        emit({ outcome: 'preview', ...reviewed });
        return ExitCode.Success;
    }
    if (approved !== reviewed.sha256) {
        emit({ outcome: 'approval-mismatch' });
        return ExitCode.Failure;
    }
    try {
        const result = await exercisePlan(reviewed.plan, reviewed.target);
        emit({ sha256: reviewed.sha256, ...result });
        return result.outcome === 'passed' ? ExitCode.Success : ExitCode.Failure;
    }
    catch {
        emit({ sha256: reviewed.sha256, outcome: 'blocked', reason: 'fixture-or-browser-unavailable' });
        return ExitCode.Failure;
    }
}
