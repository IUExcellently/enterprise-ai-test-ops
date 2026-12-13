import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/parse.js';
const reject = () => { throw new Error('离线清单超限、结构无效或版本不支持'); };
function object(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        return reject();
    return value;
}
function parse(bytes, limit) {
    if (!(bytes instanceof Uint8Array) || bytes.length > limit)
        return reject();
    const result = parseAssetBytes(bytes, 'input.json', 'json');
    return result.ok ? object(result.value) : reject();
}
function fingerprint(bytes) {
    return 'sha256:' + createHash('sha256').update(bytes).digest('hex');
}
const controls = ['uploadByteLimit', 'uploadTypeAllowlist', 'uploadContentValidation', 'privateStorage',
    'downloadOwnershipCheck', 'downloadAttachmentDisposition', 'downloadExpirySeconds'];
/** 只读调用方提供的字节；摘要声明不代表已验证制品，配置声明不代表线上已强制执行。 */
export function reviewOfflineAssetPolicy(lockBytes, policyBytes) {
    const lock = parse(lockBytes, 1024 * 1024);
    const policy = parse(policyBytes, 4096);
    if (lock.lockfileVersion !== 3 || policy.version !== 1 || Object.keys(policy).some(k => !['version', 'controls'].includes(k)))
        return reject();
    const declared = object(policy.controls);
    if (Object.keys(declared).some(k => !controls.some(control => control === k)))
        return reject();
    const packages = object(lock.packages);
    if (!Object.hasOwn(packages, '') || Object.keys(packages).length > 2049)
        return reject();
    object(packages['']);
    const inventory = { thirdPartyRecords: 0, localOrLinkedRecords: 0, missingExactVersion: 0, missingStrongIntegrity: 0, missingLicenseDeclaration: 0 };
    for (const [location, value] of Object.entries(packages)) {
        if (location === '')
            continue;
        const entry = object(value);
        if ('link' in entry && typeof entry.link !== 'boolean')
            return reject();
        if (entry.link === true || !location.startsWith('node_modules/')) {
            inventory.localOrLinkedRecords++;
            continue;
        }
        inventory.thirdPartyRecords++;
        if (typeof entry.version !== 'string' || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/.test(entry.version))
            inventory.missingExactVersion++;
        const integrity = typeof entry.integrity === 'string' ? entry.integrity : '';
        const digest = /^sha512-([A-Za-z0-9+/]{86}==)$/.exec(integrity)?.[1];
        if (!digest || Buffer.from(digest, 'base64').toString('base64') !== digest)
            inventory.missingStrongIntegrity++;
        if (typeof entry.license !== 'string' || !entry.license.trim())
            inventory.missingLicenseDeclaration++;
    }
    const fileControls = controls.map(control => {
        const v = declared[control];
        if (v == null)
            return { control, status: 'unknown' };
        const numeric = control === 'uploadByteLimit' || control === 'downloadExpirySeconds';
        if (numeric ? (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) : typeof v !== 'boolean')
            return reject();
        return { control, status: v === false || v === 0 ? 'needs-review' : 'declared' };
    });
    return { kind: 'offline-asset-policy-review', lockDigest: fingerprint(lockBytes), policyDigest: fingerprint(policyBytes),
        inventory, fileControls, advisoryLookup: 'not-performed', runtimeEnforcement: 'not-verified', formalEvidence: false };
}
