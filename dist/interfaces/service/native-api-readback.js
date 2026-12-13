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
/** 只核对固定只读 API 当前格式，逐项对照原生 ExecutionRecord；未知或不一致不投影为成功。 */
export function verifyNativeApiObservations(bytes, runId, row) {
    if (!bytes.length || bytes.length > 2048 || row.attempts.length !== 1)
        return deny();
    const original = parseAssetBytes(bytes, 'observation.json', 'json');
    const v = original.ok ? original.value : null;
    const native = row.attempts[0]?.steps;
    if (!keys(v, 'requestCount runId steps version') || v.version !== 1 || v.runId !== runId || !Array.isArray(v.steps) ||
        v.steps.length !== 4 || native?.length !== 4)
        return deny();
    const observations = v.steps.map((s, i) => {
        if (!keys(s, 'assertions passedAssertions status step') || s.step !== stepIds[i] || s.step !== native[i]?.id || s.status !== native[i]?.status ||
            (s.status !== 'Passed' && s.status !== 'Failed' && s.status !== 'Blocked') || s.assertions !== 2 ||
            (s.passedAssertions !== 0 && s.passedAssertions !== 1 && s.passedAssertions !== 2) ||
            (s.status === 'Passed') !== (s.passedAssertions === 2) || (s.status === 'Blocked' && s.passedAssertions !== 0) ||
            (s.status !== 'Blocked' && (native[i]?.assertions.length !== 1 || native[i]?.assertions[0]?.passed !== (s.status === 'Passed'))))
            return deny();
        return { id: s.step, status: s.status, passing: s.passedAssertions, total: s.assertions };
    });
    const requests = observations.filter(s => s.status !== 'Blocked').length;
    if (v.requestCount !== requests)
        return deny();
    return { requests, observations };
}
/** 既读取原生评估，也检验独立观测的归属、原始字节和计数。不能凭投影 JSON 声称通过。 */
export function readNativeApiClosure(directory, runId, caseId) {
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
    const observation = verifyNativeApiObservations(raw, runId, row);
    const record = records[0], native = record?.attempts[0]?.steps;
    if (records.length !== 1 || !record || record.id !== row.executionId || record.attempts.length !== 1 || native?.length !== 4 ||
        observation.observations.some((o, i) => {
            const step = native[i], assertion = step?.assertions?.[0];
            return step?.id !== o.id || step.status !== o.status || (o.status === 'Blocked' ? !!step.assertions?.length :
                !assertion || assertion.expected !== String(o.total) || assertion.actual !== String(o.passing));
        }))
        return deny();
    return { assessment: a, row, evidence: { id: e.id, digest, bytes: raw.length }, ...observation };
}
