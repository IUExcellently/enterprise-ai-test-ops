import { createHash } from 'node:crypto';
import { canonicalJson } from '../assets/digest.js';
import { parseAssetBytes } from '../assets/parse.js';
import { reviewApiPlan } from './api-plan.js';
import { compileEfficientWeb, verifyEfficientWebSources } from './efficient-web.js';
function reject() { throw new Error('Web 与独立只读 API 目录不匹配'); }
const digest = (bytes) => 'sha256:' + createHash('sha256').update(bytes).digest('hex');
function exact(value, keys) {
    const allowed = keys.split(' ');
    return !!value && typeof value === 'object' && !Array.isArray(value) &&
        Object.keys(value).length === allowed.length && allowed.every(key => Object.hasOwn(value, key));
}
/**
 * 独立目录按 Web 步序逐项声明匿名 GET；路径相同本身既不能授权发请求，也不能证明两个环境同源。
 * 调用方从独立登记材料提供当前目录原始摘要。这里只核对绑定，不替代业务语义审核或 API 许可。
 */
export function bindEfficientWebApi(input, documents, catalogBytes, expectedCatalogDigest) {
    if (!(catalogBytes instanceof Uint8Array) || !catalogBytes.length || catalogBytes.length > 32768)
        reject();
    const raw = Buffer.from(catalogBytes);
    const catalogDigest = digest(raw);
    if (catalogDigest !== expectedCatalogDigest)
        reject();
    const parsed = parseAssetBytes(raw, 'api-bindings.json', 'json');
    if (!parsed.ok)
        reject();
    const catalog = parsed.value;
    const { plan, planDigest, scriptDigest } = compileEfficientWeb(input);
    verifyEfficientWebSources(plan, documents);
    const responses = plan.steps.flatMap((s, i) => s.op === 'expect-response' ? [{ s, webStep: i + 1 }] : []);
    if (!exact(catalog, 'version webPlanDigest webCaseId target entries') || catalog.version !== 1 ||
        catalog.webPlanDigest !== planDigest || catalog.webCaseId !== plan.caseId ||
        !responses.length || responses.length > 16 || !Array.isArray(catalog.entries) ||
        catalog.entries.length !== responses.length)
        reject();
    const entries = catalog.entries;
    const refs = new Map();
    for (const doc of documents) {
        if (doc.source !== 'PRD')
            continue;
        const text = new TextDecoder('utf-8', { fatal: true }).decode(doc.bytes);
        if (text.trimStart().startsWith('[') || text.trimStart().startsWith('{'))
            reject();
        const hash = digest(doc.bytes);
        for (const line of text.split(/\r?\n/u)) {
            const ref = /^\s*(?:[-*]|#{1,6})?\s*([\p{L}\p{N}_.:-]{1,96})\s+\S/u.exec(line)?.[1];
            if (ref)
                refs.set(hash + ':' + ref, (refs.get(hash + ':' + ref) ?? 0) + 1);
        }
    }
    const sensitive = /password|passwd|secret|token|cookie|credential|otp|login|logout|submit|delete|approve|purchase|payment|upload|download|send|publish|save|apikey|bearer|authorization|密码|口令|密钥/iu;
    const links = responses.map(({ s, webStep }, index) => {
        const entry = entries[index];
        if (!exact(entry, 'webStep apiCaseId method auth path status ref digest') ||
            entry.webStep !== webStep || entry.method !== 'GET' || entry.auth !== 'none' ||
            typeof entry.apiCaseId !== 'string' || entry.apiCaseId === plan.caseId ||
            [entry.apiCaseId, s.path, plan.caseId, s.ref].some(value => sensitive.test(value.normalize('NFKC').replace(/[_.:-]/gu, ''))) ||
            refs.get(s.digest + ':' + s.ref) !== 1 || s.source !== 'PRD' || entry.ref !== s.ref || entry.digest !== s.digest ||
            entry.path !== s.path || entry.status !== s.expected)
            reject();
        return { webStep, apiCaseId: entry.apiCaseId, path: s.path, status: s.expected, ref: s.ref, digest: s.digest };
    });
    // 不接受附加正文、请求头、观测值或授权字段。限制回环地址、唯一步骤和路径的规则复用原生契约。
    const apiPlanJson = canonicalJson({ version: 1, target: catalog.target,
        steps: links.map(link => ({ id: link.apiCaseId, path: link.path, expect: { status: link.status } })) });
    const { plan: apiPlan, sha256 } = reviewApiPlan(Buffer.from(apiPlanJson));
    const binding = { version: 1, webCaseId: plan.caseId, webPlanDigest: planDigest,
        scriptDigest, catalogDigest, apiPlanDigest: 'sha256:' + sha256, links };
    return { ...binding, bindingDigest: digest('efficient-web-api:v1\0' + canonicalJson(binding)), apiPlan, apiPlanJson,
        apiOutcome: 'not-run', formalReady: false, executionAuthorized: false,
        evidenceAuthorized: false };
}
