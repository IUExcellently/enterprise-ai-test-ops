import { createHash, verify } from 'node:crypto';
import { readFileSync, realpathSync, openSync, writeFileSync, fsyncSync, closeSync, lstatSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join, resolve } from 'node:path';
import { strictEvidenceDigest } from '../../core/strict-evidence/index.js';
import { canonicalJson } from '../../core/assets/index.js';
import { preflightFormalUi } from '../../core/ui-reference/formal-preflight.js';
const reject = () => { throw Error('formal-ui-authority-rejected'); };
const hash = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
const slug = (v) => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/u.test(v);
const pub = (k) => k.type === 'public' && k.asymmetricKeyType === 'ed25519' ? hash(k.export({ type: 'spki', format: 'der' })) : reject();
export const formalUiEvidencePolicy = Object.freeze({ allow: ['structured-numeric-css-metrics'], maxItems: 1, maxRunBytes: 32768, screenshots: false, dom: false, trace: false, video: false, network: false, console: false, custom: false });
function file(path) { const u = new URL(path, import.meta.url); return readFileSync(fileURLToPath(u).replace(/\.js$/u, import.meta.url.endsWith('.ts') ? '.ts' : '.js')); }
export function inspectFormalUiComponents() {
    const chrome = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
    // 本机固定启动器读取实际字节；非 macOS 仅允许审签工程测试，真正派发由平台入口阻断。
    const platform = process.platform === 'darwin'
        ? [readFileSync(chrome), readFileSync('/usr/bin/sandbox-exec')]
        : [Buffer.from('platform-without-browser-runtime:' + process.platform)];
    const components = [file('./formal-ui-permit.js'), file('./formal-ui-native.js'), file('./formal-ui-store.js'),
        file('../../core/strict-evidence/index.js'), file('../../adapters/playwright/synthetic-fixed-document.js'),
        file('../../adapters/playwright/ui-live-session.js'), ...platform];
    return { collectorDigest: hash(file('../../adapters/playwright/formal-ui-metrics.js')),
        executorDigest: hash(canonicalJson(components.map(hash))), evidencePolicyDigest: strictEvidenceDigest('formal-ui-numeric') };
}
/** 两个独立审核人分别签原始计划、独立运行身份和具体采证边界；预检本身没有执行能力。 */
function permitBytes(input, scope, trust, live) {
    const p = preflightFormalUi(input), pins = live ? inspectFormalUiComponents() : p.pins;
    if (Object.entries(pins).some(([k, v]) => p.pins[k] !== v))
        return reject();
    if (![scope.assetsDigest, scope.buildDigest].every(d => /^sha256:[0-9a-f]{64}$/u.test(d)))
        return reject();
    const ids = [input.referenceReviewer, trust.runReviewer, trust.evidenceReviewer], keys = [pub(input.referenceKey), pub(trust.runKey), pub(trust.evidenceKey)];
    if (ids.some(x => !slug(x)) || new Set(ids).size !== 3 || new Set(keys).size !== 3 ||
        [scope.runId, scope.batchId, scope.project, scope.application, scope.gateId, scope.nonce].some(x => !slug(x)) || scope.nonce.length < 16)
        return reject();
    const paths = [scope.ledgerDirectory, scope.runsDirectory, scope.assetsDirectory];
    if (new Set(paths).size !== 3 || paths.some(x => realpathSync(x) !== resolve(x) || resolve(x) !== x || !lstatSync(x).isDirectory()) ||
        (lstatSync(scope.ledgerDirectory).mode & 0o077) !== 0)
        return reject();
    const from = Date.parse(scope.notBefore), to = Date.parse(scope.notAfter);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to || to - from > 300000)
        return reject();
    const payload = { version: 'formal-ui-permit/v1', scope: { ...scope }, pins: p.pins, referenceSignature: input.referenceSignature, identities: ids, keys, context: p.context, assertions: p.assertions, policy: formalUiEvidencePolicy, maxDurationMs: p.maxDurationMs };
    return { run: Buffer.from(canonicalJson({ purpose: 'execute-fixed-ui', payload })), evidence: Buffer.from(canonicalJson({ purpose: 'collect-numeric-ui', payload })) };
}
export function prepareFormalUiPermit(input, scope, trust) { return permitBytes(input, scope, trust, true); }
function checkSignatures(input, s, t, sig, live) {
    const data = permitBytes(input, s, t, live);
    if (!['run', 'evidence'].every(k => typeof sig[k] === 'string' && /^[A-Za-z0-9+/]{86}==$/u.test(sig[k]) && verify(null, data[k], k === 'run' ? t.runKey : t.evidenceKey, Buffer.from(sig[k], 'base64'))))
        return reject();
    return data;
}
export function verifyFormalUiSignatures(input, s, t, sig) { return checkSignatures(input, s, t, sig, true); }
/** 只读历史对账：验证原始双签字节，不授予启动、派发或采证权限。 */
export function verifyHistoricalFormalUiSignatures(input, s, t, sig) { return checkSignatures(input, s, t, sig, false); }
export function consumeFormalUiPermit(input, s, t, sig) {
    const data = verifyFormalUiSignatures(input, s, t, sig), now = Date.now();
    if (now < Date.parse(s.notBefore) || now >= Date.parse(s.notAfter))
        return reject();
    // 即使执行中断也不自动归还许可；不覆盖旧运行，不尝试重新执行。
    const existing = lstatSync(s.ledgerDirectory);
    if (existing.uid !== process.getuid?.())
        return reject();
    const fd = openSync(join(s.ledgerDirectory, 'ui-' + s.runId + '.used'), 'wx', 0o600);
    try {
        writeFileSync(fd, canonicalJson({ runId: s.runId, nonce: s.nonce, runDigest: hash(data.run), evidenceDigest: hash(data.evidence), startedAt: new Date().toISOString() }));
        fsyncSync(fd);
    }
    finally {
        closeSync(fd);
    }
    const root = openSync(s.ledgerDirectory, 'r');
    try {
        fsyncSync(root);
    }
    finally {
        closeSync(root);
    }
    return Math.min(now + preflightFormalUi(input).maxDurationMs, Date.parse(s.notAfter));
}
