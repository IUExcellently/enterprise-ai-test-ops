import { createHash } from 'node:crypto';
import { canonicalJson } from '../../core/assets/digest.js';
import { prepareProtectedSemantic, runProtectedSemantic } from './protected-semantic.js';
const reject = () => { throw Error('semantic-batch-rejected'); };
const exact = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).sort().join(',') === keys;
const bytes = (value) => Buffer.from(canonicalJson(value));
/**
 * 从独立录入的 PRD/UED 条目编译合成夹具用例。出处只是待审核的引用，不是已验证的授权事实。
 * 唯一支持的预期为目标选中；矛盾交给人工，不按页面现状生成或改写预期。
 */
export function compileSemanticBatch(input) {
    if (!exact(input, 'catalog,expectations,steps') || !Array.isArray(input.expectations))
        return reject();
    const { catalog, steps, catalogDigest, planDigest } = prepareProtectedSemantic(bytes(input.catalog), bytes(input.steps));
    const refs = input.expectations;
    if (refs.length !== steps.length)
        return reject();
    const current = { tab: catalog.tabs[0], option: catalog.options[0] };
    const expectations = steps.map((step, index) => {
        const row = refs[index];
        if (current[step.kind] !== step.from || !exact(row, 'expected,ref,source') ||
            (row.source !== 'PRD' && row.source !== 'UED') || typeof row.ref !== 'string' ||
            !/^[\p{L}\p{N}._:-]{1,96}$/u.test(row.ref) || row.expected !== step.to)
            return reject();
        current[step.kind] = step.to;
        return { source: row.source, ref: row.ref, expected: row.expected };
    });
    const payload = canonicalJson({ catalog, steps, expectations });
    const batchDigest = 'sha256:' + createHash('sha256').update('semantic-batch-v1\n').update(payload).digest('hex');
    // 脚本不携带许可或目标地址，宿主另行提供已准入的 Playwright 页面、固定摘要及守卫。
    const script = 'export default function run({runSemanticBatch,page,pinnedDigest,signal,verifyBoundary}) {\n' +
        '  return runSemanticBatch(page, ' + payload + ', pinnedDigest, signal, verifyBoundary);\n}';
    return { catalog, steps, expectations, batchDigest, catalogDigest, planDigest, script,
        executionAuthorized: false, evidenceAuthorized: false, formalReady: false };
}
/** 仅供已隔离工程宿主调用，沿用既有选项/标签页操作、自动等待、前置检查和中断边界。 */
export async function runSemanticBatch(page, input, pinnedDigest, signal, verifyBoundary) {
    const batch = compileSemanticBatch(input);
    if (batch.batchDigest !== pinnedDigest)
        return reject();
    signal.throwIfAborted();
    try {
        const result = await runProtectedSemantic(page, bytes(batch.catalog), bytes(batch.steps), batch, signal, verifyBoundary);
        signal.throwIfAborted();
        return { ...result, batchDigest: batch.batchDigest, modelCalls: 0,
            remaining: batch.steps.length - result.observed.length, intervention: result.status === 'Failed' ? 'review-failure' : null };
    }
    catch {
        // 操作可能已生效，异常不能据此重试，也不能将未得出的断言判为业务失败。
        signal.throwIfAborted();
        return { status: 'Unknown', batchDigest: batch.batchDigest, observed: null, remaining: null,
            intervention: 'reconcile-before-retry', modelCalls: 0, formalReady: false, nativeRun: null, evidenceCount: 0 };
    }
}
