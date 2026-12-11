import { createPublicKey, verify } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { canonicalJson, parseAssetBytes } from '../../core/assets/index.js';
const hex = /^sha256:[0-9a-f]{64}$/u;
const human = /^[a-z0-9][a-z0-9_.-]{0,63}$/u;
const fail = () => { throw Error('independent-table-approval-required'); };
const fields = (x, keys) => x !== null && typeof x === 'object' && !Array.isArray(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
function json(bytes, id) {
    const p = parseAssetBytes(bytes, id, 'json');
    if (!p.ok)
        return fail();
    return p.value;
}
function moment(v) {
    if (typeof v !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u.test(v))
        return fail();
    const t = Date.parse(v);
    if (!Number.isSafeInteger(t) || new Date(t).toISOString() !== v)
        return fail();
    return t;
}
export function parseTableTrust(bytes, uid) {
    const x = json(bytes, 'table-trust.json');
    if (!fields(x, ['version', 'runnerUid', 'reviewerId', 'reviewerPublicKey']) || x.version !== 1 ||
        !Number.isSafeInteger(uid) || uid < 1 || x.runnerUid !== uid ||
        typeof x.reviewerId !== 'string' || !human.test(x.reviewerId) || typeof x.reviewerPublicKey !== 'string')
        return fail();
    const key = createPublicKey(x.reviewerPublicKey);
    if (key.asymmetricKeyType !== 'ed25519')
        return fail();
    return { reviewerId: x.reviewerId, key };
}
export function verifyTableGrant(bytes, trust, reviewDigest, now) {
    const x = json(bytes, 'table-grant.json');
    if (!fields(x, ['authority', 'reviewDigest', 'nonce', 'round', 'approvedAt', 'expiresAt', 'signature']) ||
        x.authority !== 'ai-testops-table-consumer-v1' || !hex.test(reviewDigest) || x.reviewDigest !== reviewDigest ||
        typeof x.nonce !== 'string' || !/^[a-f0-9]{32}$/u.test(x.nonce) ||
        (x.round !== 1 && x.round !== 2 && x.round !== 3) || typeof x.signature !== 'string' || !/^[a-zA-Z0-9_-]{86}$/u.test(x.signature))
        return fail();
    const start = moment(x.approvedAt), end = moment(x.expiresAt);
    if (!Number.isSafeInteger(now) || start > now || end <= now || end - start > 3600000)
        return fail();
    const round = x.round;
    const { signature, ...scope } = x, sig = Buffer.from(signature, 'base64url');
    if (sig.toString('base64url') !== signature || !verify(null, Buffer.from(canonicalJson(scope)), trust.key, sig))
        return fail();
    return { nonce: x.nonce, round, approvedAt: new Date(start).toISOString(), expiresAt: end, reviewerId: trust.reviewerId };
}
/** 信任配置只从系统固定目录读取。项目目录、环境变量或 CLI 不能选择公钥及轮次账本。 */
export function tableAuthorityPaths() {
    const uid = process.getuid?.();
    if (process.platform !== 'darwin' || !uid)
        return fail();
    const systemEtc = realpathSync.native('/etc');
    for (let dir = systemEtc;;) {
        const st = lstatSync(dir);
        if (!st.isDirectory() || st.uid !== 0 || (st.mode & 0o022) !== 0)
            return fail();
        const parent = dirname(dir);
        if (dir === parent)
            break;
        dir = parent;
    }
    const root = join(systemEtc, 'ai-testops');
    const metadata = lstatSync(root);
    if (!metadata.isDirectory() || metadata.uid !== 0 || (metadata.mode & 0o022) !== 0)
        return fail();
    const file = join(root, 'table-core.json'), st = lstatSync(file);
    if (!st.isFile() || st.nlink !== 1 || st.uid !== 0 || (st.mode & 0o022) !== 0)
        return fail();
    const ledgerDir = join(root, 'table-core-ledger'), ledger = lstatSync(ledgerDir);
    if (!ledger.isDirectory() || ledger.uid !== uid || (ledger.mode & 0o077) !== 0)
        return fail();
    return { uid, file, ledgerDir };
}
