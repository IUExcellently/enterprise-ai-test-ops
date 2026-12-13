import { inspectStaticReferenceBundle } from '../../adapters/fs-asset-source/static-reference-bundle.js';
import { createHash, verify } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { captureStaticUiContentReference, captureUiFidelityLab, captureUiFidelityReference } from '../../adapters/playwright/ui-fidelity-lab.js';
import { canonicalJson, createAssetId, parseAssetBytes } from '../../core/assets/index.js';
import { explicitScopePublicTrust } from '../../core/project-scope-review/detached.js';
import { proposeOfflineNodeMappings } from '../../core/ui-reference/figma-mapping.js';
import { prepareOfflineFigmaNodes, prepareOfflineFigmaReference } from '../../core/ui-reference/figma-offline.js';
import { compareUiFidelity, digestUiFidelityReference, uiFidelityReviewBytes } from '../../core/ui-reference/fidelity.js';
import { projectFidelityLabReport, renderFidelityLabReport } from '../../core/ui-reference/fidelity-report.js';
import { ExitCode } from '../../shared/exit-codes.js';
import { loadReviewFile } from './review-bundle.js';
const HELP = [
    '用法：testops ui-fidelity-lab prepare <desktop|tablet|mobile> [--reviewer <审核人标识>] [--pixels]',
    '      testops ui-fidelity-lab compare <normal|fault|recovery> <desktop|tablet|mobile> --approval <文件> --public-key <文件>',
    '          [--format json|html|csv|xlsx] [--out <新文件>] [--pixels]',
    '      testops ui-fidelity-lab static-bundle <私有资源目录绝对路径> <清单.json> --digest <独立固定摘要>',
    '      testops ui-fidelity-lab static-draft <无脚本清单.json> <desktop|tablet|mobile> --digest <固定摘要>',
    '      testops ui-fidelity-lab figma-draft <本地节点.json> --digest <sha256:摘要> --file-key <标识> --node-id <节点> --revision <版本> [--context <本地上下文.json>]',
    '      testops ui-fidelity-lab figma-map <本地节点.json> <页面摘要.json> --digest <节点文件摘要> --scope-digest <页面摘要文件摘要> --file-key <标识> --node-id <节点> --revision <版本>',
    '仅内置离线合成、参考审批和工程差异；不会授予正式执行、采证或门禁。'
].join('\n') + '\n';
const mode = (x) => x === 'normal' || x === 'fault' || x === 'recovery';
const viewport = (x) => x === 'desktop' || x === 'tablet' || x === 'mobile';
const digest = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const safeId = (x) => typeof x === 'string' && /^[A-Za-z0-9_.-]{1,96}$/u.test(x);
function approval(file) {
    const p = parseAssetBytes(loadReviewFile(file, 4096), 'reference-approval.json', 'json');
    if (!p.ok || !p.value || typeof p.value !== 'object' || Array.isArray(p.value))
        throw Error('bad-reference-approval');
    const { version, referenceDigest, reviewer, signature, ...rest } = p.value;
    if (version !== 1 || Object.keys(rest).length || typeof referenceDigest !== 'string' || !/^sha256:[a-f0-9]{64}$/u.test(referenceDigest) ||
        !safeId(reviewer) || typeof signature !== 'string' || !/^[A-Za-z0-9+/]{86}==$/u.test(signature))
        throw Error('bad-reference-approval');
    return { referenceDigest, reviewer, signature };
}
export async function runUiFidelityLab(argv, io, signal) {
    const usage = () => { io.stderr(HELP); return ExitCode.Usage; };
    let a;
    try {
        a = parseArgs({ args: [...argv], allowPositionals: true, options: { help: { type: 'boolean', short: 'h' }, pixels: { type: 'boolean' }, reviewer: { type: 'string' },
                approval: { type: 'string' }, 'public-key': { type: 'string' }, format: { type: 'string' }, out: { type: 'string' },
                digest: { type: 'string' }, 'scope-digest': { type: 'string' }, 'file-key': { type: 'string' }, 'node-id': { type: 'string' }, revision: { type: 'string' }, context: { type: 'string' } } });
    }
    catch {
        return usage();
    }
    if (a.values.help) {
        io.stdout(HELP);
        return ExitCode.Success;
    }
    const [command, one, two, ...rest] = a.positionals, p = a.values, keys = Object.keys(p), only = (names) => keys.every(k => names.includes(k));
    if (rest.length)
        return usage();
    const emit = (x) => io.stdout(canonicalJson(x) + '\n');
    try {
        if (command === 'prepare' && viewport(one) && !two && only(['reviewer', 'pixels'])) {
            if (p.reviewer !== undefined && !safeId(p.reviewer))
                return usage();
            const { reference, original } = await captureUiFidelityReference(one, signal, { pixels: p.pixels === true });
            const referenceDigest = digestUiFidelityReference(reference, original);
            emit({ version: 1, state: 'draft', reference, referenceDigest, ...(p.reviewer ? { reviewer: p.reviewer,
                    signingBytesBase64: uiFidelityReviewBytes(referenceDigest, p.reviewer).toString('base64') } : {}) });
            return ExitCode.Success;
        }
        if (command === 'static-bundle' && one && two && only(['digest']) && p.digest) {
            const result = inspectStaticReferenceBundle(one, loadReviewFile(two, 16384), p.digest);
            emit({ manifestDigest: result.manifestDigest, fileDigests: result.files.map(f => f.digest), fileCount: result.files.length,
                safeDraftCreated: !!result.safeDraft, componentCount: result.safeDraft?.componentIds.length ?? 0,
                draftDocumentDigest: result.safeDraft?.documentDigest ?? null, rawRenderingAuthorized: false, evidenceAuthorized: false });
            return ExitCode.Success;
        }
        if (command === 'static-draft' && one && viewport(two) && only(['digest']) && p.digest) {
            const bytes = loadReviewFile(one, 32768);
            if (digest(bytes) !== p.digest)
                throw Error('static-source-drift');
            const view = await captureStaticUiContentReference(bytes, two, signal);
            emit({ status: view.status, reference: view.reference, referenceDigest: view.referenceDigest, documentDigest: view.documentDigest, networkRequests: view.networkRequests, formalGate: false });
            return ExitCode.Success;
        }
        if (command === 'figma-map' && one && two && only(['digest', 'scope-digest', 'file-key', 'node-id', 'revision']) && p.digest && p['scope-digest'] && p['file-key'] && p['node-id'] && p.revision) {
            const bytes = loadReviewFile(one, 1024 * 1024), scopeBytes = loadReviewFile(two, 128 * 1024);
            if (digest(scopeBytes) !== p['scope-digest'])
                throw Error('scope-drift');
            const parsed = parseAssetBytes(scopeBytes, 'scope.json', 'json');
            if (!parsed.ok)
                throw Error('invalid-scope');
            const m = proposeOfflineNodeMappings(bytes, { sourceDigest: p.digest, fileKey: p['file-key'], nodeId: p['node-id'], revision: p.revision }, parsed.value);
            emit(m);
            return ExitCode.Success;
        }
        if (command === 'figma-draft' && one && !two && only(['digest', 'file-key', 'node-id', 'revision', 'context']) && p.digest && p['file-key'] && p['node-id'] && p.revision) {
            const bytes = loadReviewFile(one, 1024 * 1024), pin = { sourceDigest: p.digest, fileKey: p['file-key'], nodeId: p['node-id'], revision: p.revision };
            if (!p.context)
                emit(prepareOfflineFigmaNodes(bytes, pin));
            else {
                const context = parseAssetBytes(loadReviewFile(p.context, 8192), 'reference-context.json', 'json');
                if (!context.ok)
                    throw Error('failed-context');
                const v = prepareOfflineFigmaReference(bytes, pin, context.value);
                emit({ state: v.state, reference: v.reference, referenceDigest: v.referenceDigest, omitted: v.omitted, excluded: v.excluded,
                    unresolved: v.unresolved, networkRequests: 0, formalGate: false });
            }
            return ExitCode.Success;
        }
        if (command !== 'compare' || !mode(one) || !viewport(two) || !only(['approval', 'public-key', 'format', 'out', 'pixels']) || !p.approval || !p['public-key'])
            return usage();
        const format = p.format ?? 'json';
        if (!['json', 'csv', 'html', 'xlsx'].includes(format) || format === 'xlsx' && !p.out)
            return usage();
        const signed = approval(p.approval), { key } = explicitScopePublicTrust({ reviewerId: signed.reviewer, publicKeyPem: loadReviewFile(p['public-key'], 1024).toString('utf8') });
        const sig = Buffer.from(signed.signature, 'base64');
        if (key.asymmetricKeyType !== 'ed25519' || sig.toString('base64') !== signed.signature ||
            !verify(null, uiFidelityReviewBytes(signed.referenceDigest, signed.reviewer), key, sig))
            throw Error('unknown-approval');
        const runId = createAssetId('TestRun');
        const c = await captureUiFidelityLab(one, two, runId, signal, { pixels: p.pixels === true, expectedReferenceDigest: signed.referenceDigest });
        const evidence = { id: createAssetId('Evidence'), kind: 'Evidence', run: { id: runId }, type: 'other', mediaType: 'application/json',
            nature: 'raw', size: c.observationBytes.byteLength, digest: digest(c.observationBytes) };
        const comparison = compareUiFidelity(c.reference, c.original, { referenceDigest: signed.referenceDigest, runId,
            evidenceId: evidence.id, evidenceDigest: evidence.digest, review: { state: 'approved', reviewer: signed.reviewer, signature: signed.signature } }, evidence, c.observationBytes, key);
        const report = projectFidelityLabReport({ mode: one, viewport: two, observationSessionId: runId, actualSourceDigest: c.actualSourceDigest,
            comparison, context: c.observation.context, diagnostics: c.diagnostics, observation: c.observation, ...(c.pixelSummary ? { pixel: c.pixelSummary } : {}) });
        const body = renderFidelityLabReport(report, format);
        if (p.out) {
            writeFileSync(p.out, body, { mode: 0o600, flag: 'wx' });
            emit({ status: comparison.status, digest: digest(body), candidates: report.candidates.length, formalGate: false, nativeRunStore: false });
        }
        else
            io.stdout(body.toString('utf8'));
        return comparison.status === 'passed' ? ExitCode.Success : ExitCode.Failure;
    }
    catch {
        io.stderr('UI 工程材料、独立参考审核、固定观察或报告目的地未通过核验。没有放行正式门禁。\n');
        return ExitCode.Failure;
    }
}
