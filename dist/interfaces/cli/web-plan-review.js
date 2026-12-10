import { parseArgs } from 'node:util';
import { PLAN_MAX_BYTES } from '../../core/generation/plan.js';
import { makeWebPlanReview } from '../../core/generation/web-plan-review.js';
import { makeWebScenarioReview, WEB_SCENARIO_MAX_BYTES } from '../../core/generation/web-scenario-review.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
const HELP = '用法：testops web-plan-review <plan.json> --target <本机合成页面地址> --viewport <宽x高> [--viewport <宽x高>] [--evidence summary|failure-screenshot] [--scenario-scope <scope.json>] [--json]\n'
    + '只读生成待审材料；不访问页面、不启动浏览器、不采证，也不生成可执行授权。\n';
export function runWebPlanReview(argv, io) {
    let parsed;
    try {
        parsed = parseArgs({ args: [...argv], strict: true, allowPositionals: true, options: {
                'scenario-scope': { type: 'string' }, target: { type: 'string' }, viewport: { type: 'string', multiple: true }, evidence: { type: 'string' },
                json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
            } });
    }
    catch {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    const { target, viewport, evidence = 'summary' } = parsed.values;
    const [file] = parsed.positionals;
    if (parsed.values.help) {
        io.stdout(HELP);
        return ExitCode.Success;
    }
    if (parsed.positionals.length !== 1 || !file || !target || !viewport?.length ||
        (evidence !== 'summary' && evidence !== 'failure-screenshot')) {
        io.stderr(HELP);
        return ExitCode.Usage;
    }
    try {
        const scopeFile = parsed.values['scenario-scope'];
        const receipt = scopeFile === undefined ? makeWebPlanReview(loadReviewFile(file, PLAN_MAX_BYTES), target, viewport, evidence)
            : makeWebScenarioReview(loadReviewFile(file, WEB_SCENARIO_MAX_BYTES), loadReviewFile(scopeFile, WEB_SCENARIO_MAX_BYTES), target, viewport, evidence);
        io.stdout(JSON.stringify({ reportVersion: 1, ...receipt }, null, parsed.values.json ? undefined : 2) + '\n');
        return ExitCode.Success;
    }
    catch {
        io.stdout('{"reportVersion":1,"outcome":"invalid-review","executed":false,"browserStarted":false,"authorization":"not-granted"}\n');
        return ExitCode.Failure;
    }
}
