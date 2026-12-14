import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
import { compileEfficientWeb, verifyEfficientWebSources } from './efficient-web.js';
import { prepareEfficientUi } from '../ui-reference/efficient-web-ui.js';
import { syntheticTarget } from './target.js';
const deny = () => { throw Error('invalid-efficient-web-review-v2'); };
const digest = (value) => 'sha256:' + createHash('sha256').update(value).digest('hex');
const sensitive = /password|passwd|secret|token|cookie|credential|otp|login|logout|submit|delete|approve|purchase|payment|upload|download|send|publish|save|密码|验证码|口令|登录|注销|支付|提交|删除|审批|批准|发送|上传|下载|发布|保存|转账/iu;
function declaration(steps, index) {
    const s = steps[index];
    const next = steps[index + 1];
    const base = { step: index + 1, op: s.op };
    if ('path' in s) {
        if (sensitive.test(s.path))
            return deny();
        if (s.op === 'navigate')
            return { ...base, path: s.path, effect: 'local-navigation' };
        if (steps[index - 1]?.op !== 'click')
            return deny();
        return { ...base, path: s.path, effect: 'observe', afterStep: index };
    }
    const { target } = s;
    if (!/^[\p{L}\p{N}\p{M} _.,，。！？：:()（）+-]{1,64}$/u.test(target.name) ||
        sensitive.test(target.name.normalize('NFKC').replace(/[ _.-]/gu, '')))
        return deny();
    const operation = { ...base, target };
    if ('source' in s)
        return { ...operation, effect: 'observe' };
    if (s.op === 'click' && next?.op === 'expect-response')
        return { ...operation, effect: 'read-get', path: next.path };
    const local = { ...operation, effect: 'local-ui' };
    if ('value' in s) {
        if (target.by === 'text' || s.value.length > 96 || sensitive.test(s.value.normalize('NFKC')))
            return deny();
        return { ...local, valueDigest: digest(s.value) };
    }
    if ('key' in s)
        return { ...local, key: s.key };
    return local;
}
/** 仅检查声明是否完整匹配。副作用、材料语义与真实服务身份仍待独立审核；不生成执行许可。 */
export function prepareEfficientWebReviewV2(input, scopeBytes, documents) {
    const { plan, planDigest, scriptDigest, assertions } = compileEfficientWeb(input);
    if (plan.steps[0]?.op !== 'navigate' || verifyEfficientWebSources(plan, documents).planDigest !== planDigest)
        return deny();
    const parsed = parseAssetBytes(scopeBytes, 'scope.json', 'json');
    if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object')
        return deny();
    const { target, viewport } = parsed.value;
    if (typeof target !== 'string' || !syntheticTarget(target).endsWith('/') || typeof viewport !== 'string')
        return deny();
    const m = /^([1-9]\d{2,3})x([1-9]\d{2,3})$/u.exec(viewport);
    if (!m || Number(m[1]) < 240 || Number(m[1]) > 1920 || Number(m[2]) < 240 || Number(m[2]) > 1440)
        return deny();
    const geometry = new Map();
    const lines = new Map();
    for (const doc of documents) {
        const refs = new Map();
        const text = new TextDecoder('utf-8', { fatal: true }).decode(doc.bytes);
        // 结构化 UED 不允许回退到文本匹配；几何和指标仅由已有绑定器解析。
        if (text.trimStart().startsWith('{') || text.trimStart().startsWith('[')) {
            if (doc.source !== 'UED' || doc.bytes.byteLength > 65536)
                return deny();
            geometry.set(digest(doc.bytes), doc.bytes);
            continue;
        }
        for (const line of text.split(/\r?\n/u)) {
            const ref = /^\s*(?:[-*]|#{1,6})?\s*([\p{L}\p{N}_.:-]{1,96})\s+\S/u.exec(line)?.[1];
            if (ref)
                refs.set(ref, (refs.get(ref) ?? 0) + 1);
        }
        lines.set(doc.source + ':' + digest(doc.bytes), refs);
    }
    const bindings = assertions.map(a => {
        const step = plan.steps[a.step - 1];
        if (!('expected' in step))
            return deny();
        const binding = { ...a, expectedDigest: digest(canonicalJson(step.expected)) };
        const ued = a.source === 'UED' ? geometry.get(a.digest) : undefined;
        if (ued) {
            const spec = prepareEfficientUi(plan, ued, { planDigest, step: a.step });
            if (spec.viewport.width !== Number(m[1]) || spec.viewport.height !== Number(m[2]) || spec.viewport.dpr !== 1)
                return deny();
            return { ...binding, geometryBindingDigest: spec.bindingDigest, viewport: spec.viewport, metric: spec.metric };
        }
        if (lines.get(a.source + ':' + a.digest)?.get(a.ref) !== 1)
            return deny();
        return binding;
    });
    const steps = plan.steps.map((_, i) => declaration(plan.steps, i));
    const scope = { version: 2, profile: 'synthetic-readonly', target, browser: 'chromium', viewport, evidence: 'none', steps };
    if (canonicalJson(parsed.value) !== canonicalJson(scope))
        return deny();
    const packet = { ...scope, caseId: plan.caseId, planDigest, scriptDigest, scopeDigest: digest(scopeBytes),
        assertions: bindings, engineeringOnly: true, sideEffectsVerified: false, independentApprovalRequired: true,
        policy: { method: 'GET', redirects: false, passiveResponseOnly: true, externalAccess: false },
        outcome: 'review-only', formalReady: false, executionAuthorized: false, evidenceAuthorized: false,
        apiAuthorized: false, uiAuthorized: false, securityAuthorized: false, executed: false, browserStarted: false, evidenceCollected: false };
    return { ...packet, reviewDigest: digest('ai-testops:efficient-web-review:v2\0' + canonicalJson(packet)) };
}
