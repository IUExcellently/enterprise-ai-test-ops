import { createHash } from 'node:crypto';
import { lstatSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { scanAssetPath } from '../../adapters/fs-asset-source/index.js';
import { assess } from '../../core/assessment/model.js';
import { indexAssets, parseAssetBytes } from '../../core/assets/index.js';
import { readReviewFile } from '../cli/review-bundle.js';
const deny = () => { throw Error('native-api-evidence-rejected'); };
const stepIds = ['find', 'detail', 'related', 'independent'];
const keys = (v, fields) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join(' ') === fields;
const legacyContract = { stepExpectations: stepIds.map(id => ({ id, assertions: 2 })), maxRequests: 4 };
/** 新目录必须从独立签署所绑定的原始字节派生；历史默认使用固定四步契约。 */
export function verifyNativeApiObservations(bytes, runId, row, contract = legacyContract) {
    const approved = contract.stepExpectations;
    if (!bytes.length || bytes.length > 2048 || row.attempts.length !== 1 ||
        !approved.length || approved.length > 12 || !Number.isSafeInteger(contract.maxRequests) || contract.maxRequests < 1 || contract.maxRequests > 12)
        return deny();
    const original = parseAssetBytes(bytes, 'observation.json', 'json');
    const v = original.ok ? original.value : null;
    const native = row.attempts[0]?.steps;
    if (!keys(v, 'requestCount runId steps version') || v.version !== 1 || v.runId !== runId || !Array.isArray(v.steps) ||
        v.steps.length !== approved.length || native?.length !== approved.length)
        return deny();
    const observations = v.steps.map((s, i) => {
        const binding = approved[i];
        if (!binding || !keys(s, 'assertions passedAssertions status step') || s.step !== binding.id || s.step !== native[i]?.id || s.status !== native[i]?.status ||
            (s.status !== 'Passed' && s.status !== 'Failed' && s.status !== 'Blocked') || s.assertions !== binding.assertions ||
            !Number.isSafeInteger(binding.assertions) || binding.assertions < 1 || binding.assertions > 17 ||
            typeof s.passedAssertions !== 'number' || !Number.isSafeInteger(s.passedAssertions) || s.passedAssertions < 0 || s.passedAssertions > binding.assertions ||
            (s.status === 'Passed') !== (s.passedAssertions === binding.assertions) || (s.status === 'Blocked' && s.passedAssertions !== 0) ||
            (s.status !== 'Blocked' && (native[i]?.assertions.length !== 1 || native[i]?.assertions[0]?.passed !== (s.status === 'Passed'))))
            return deny();
        return { id: binding.id, status: s.status, passing: s.passedAssertions, total: binding.assertions };
    });
    const requests = observations.filter(s => s.status !== 'Blocked').length;
    if (v.requestCount !== requests || requests > contract.maxRequests)
        return deny();
    return { requests, observations };
}
/** 既读取原生评估，也检验独立观测的归属、原始字节和计数。不能凭投影 JSON 声称通过。 */
export function readNativeApiClosure(directory, runId, caseId, contract = legacyContract) {
    if (realpathSync.native(directory) !== directory)
        return deny();
    const scan = scanAssetPath(directory), a = assess(scan);
    if (!a.valid || a.run.id !== runId || a.run.purpose !== 'formal' || a.run.state !== 'completed' || a.run.environment !== 'synthetic-loopback' ||
        a.rows.length !== 1 || a.rows[0]?.caseId !== caseId || a.rows[0].evidence.length !== 1)
        return deny();
    const row = a.rows[0], tagged = row.evidence[0];
    const documents = indexAssets(scan).documents.map(x => x.document);
    const proof = documents.filter(x => x.kind === 'Evidence');
    const records = documents.filter(x => x.kind === 'ExecutionRecord');
    const e = proof[0], path = row.executionId ? 'artifacts/' + row.executionId + '/a1/observation.json' : undefined;
    if (proof.length !== 1 || !e || !tagged || e.id !== tagged.id || e.run.id !== runId || e.execution?.id !== row.executionId ||
        e.attempt !== 1 || e.type !== 'other' || e.nature !== 'raw' || e.mediaType !== 'application/json' || e.location.path !== path ||
        !path || e.size < 1 || e.size > 2048)
        return deny();
    const file = join(directory, path), st = lstatSync(file);
    if (realpathSync.native(file) !== file || st.uid !== process.getuid?.() || (st.mode & 0o077) !== 0)
        return deny();
    const raw = readReviewFile(file, 2048);
    const digest = 'sha256:' + createHash('sha256').update(raw).digest('hex');
    if (raw.length !== e.size || digest !== e.digest)
        return deny();
    const observation = verifyNativeApiObservations(raw, runId, row, contract);
    const record = records[0], native = record?.attempts[0]?.steps;
    if (records.length !== 1 || !record || record.id !== row.executionId || record.attempts.length !== 1 || native?.length !== observation.observations.length ||
        observation.observations.some((o, i) => {
            const step = native[i], assertion = step?.assertions?.[0];
            return step?.id !== o.id || step.status !== o.status || (o.status === 'Blocked' ? !!step.assertions?.length :
                !assertion || assertion.expected !== String(o.total) || assertion.actual !== String(o.passing));
        }))
        return deny();
    return { assessment: a, row, evidence: { id: e.id, digest, bytes: raw.length }, ...observation };
}
