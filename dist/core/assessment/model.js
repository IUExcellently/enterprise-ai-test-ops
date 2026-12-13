import { reviewedDispatchEvidenceName } from '../run/reviewed-dispatch-result.js';
// 门禁和所有格式共用这一模型；业务断言失败与门禁拒绝、人工验收分别记录。
import { compareText, indexAssets, printable, } from '../assets/index.js';
import { evidenceInventory } from '../evidence-budget/index.js';
import { getTableReviewLink, tableCoverage } from "../table-intake/review.js";
import { TABLE_OBSERVATION, TABLE_FAILURE } from '../run/table-evidence.js';
import { redactText } from '../run/index.js';
import { checkWebViewportEvidence } from './web-viewport-evidence.js';
import { evaluateRules } from './rules.js';
const statuses = ['Passed', 'Failed', 'Error', 'Blocked', 'Skipped', 'Not Run', 'Flaky'];
export const safeText = (s) => printable(redactText(s, []).replace(/(?:https?:\/\/|(?:[A-Za-z]:[\\/]|\/(?:Users|home|private|tmp|var)\/)|artifacts\/)[^\s<>"']+/gi, '[位置已省略]'), 320);
const key = (id, config) => id + ':' + config;
const refKey = (r) => r.id + '@' + r.version + ':' + r.digest;
// 比较原始记录，避免脱敏或截断导致误归并；原始断言文本不进入分组输出。
export function correlateCandidates(observations) {
    const buckets = new Map();
    for (const item of observations) {
        if (!item.expected.trim() || !item.actual.trim())
            continue;
        const key = JSON.stringify([item.caseId, item.step, item.assertion, item.expected, item.actual]);
        const members = buckets.get(key) ?? [];
        members.push(item);
        buckets.set(key, members);
    }
    return [...buckets.values()]
        .filter((members) => new Set(members.map((m) => m.configuration)).size > 1)
        .map((members) => ({
        status: 'suspected',
        caseId: members[0].caseId,
        candidateIds: members.map((m) => m.id).sort(compareText),
        rootCause: null,
    }));
}
/** 只校验已通过文件完整性检查的观测元数据；不把错误上下文等辅助附件计作计划观测。 */
export function matchesDeclarativeObservation(all, runId, digest, row) {
    const candidates = all.filter((d) => d.run.id === runId &&
        d.description === 'Playwright 附件 declarative-api-observations（已按规则脱敏）');
    const observation = candidates[0];
    return candidates.length === 1 && !!observation && !!digest &&
        observation.digest === digest && observation.mediaType === 'application/json' &&
        observation.type === 'other' && observation.nature === 'derived' && observation.redaction.status === 'redacted' &&
        observation.classification === 'confidential' && observation.size > 0 && observation.size <= 64 * 1024 &&
        !!row?.executionId && observation.execution?.id === row.executionId &&
        row.attempts.length === 1 && observation.attempt === row.attempts[0]?.number;
}
/** 仅对已通过完整性检查的附件做归属核对；不在这里重新解析文件内容。 */
export function assessWebEvidence(runId, configurations, rows, attachments) {
    const slots = rows.flatMap(r => r.executionId && r.attempts.length === 1 && r.attempts[0]?.status === r.status ?
        [{ configuration: r.configuration, executionId: r.executionId, attempt: r.attempts[0].number, status: r.status }] : []);
    const result = checkWebViewportEvidence(runId, configurations, slots, attachments);
    const runAttachments = attachments.filter(e => e.run.id === runId);
    const expectedScreens = result.claims.filter(c => c.status === 'Failed').length;
    const matrix = rows.length === configurations.length && slots.length === configurations.length &&
        new Set(slots.map(s => s.executionId)).size === slots.length && new Set(configurations).size === configurations.length;
    const evidenceComplete = matrix && result.claims.every(c => c.observation === 'verified-metadata' && c.failureScreenshot !== 'missing') &&
        runAttachments.length === configurations.length + expectedScreens;
    return { ...result, evidenceComplete };
}
export function assess(scan) {
    const { documents, report } = indexAssets(scan);
    const invalid = (reasons) => ({
        reportVersion: 1,
        valid: false,
        gate: { outcome: 'invalid', reasons: [...new Set(reasons)].sort(compareText) },
        businessAcceptance: 'not-assessed',
    });
    const errors = report.issues
        .filter((i) => i.severity === 'error' || ['symlink-skipped', 'evidence-file-not-checked'].includes(i.code))
        .map((i) => i.code + (i.assetId ? ':' + i.assetId : ''));
    if (scan.mode !== 'collection')
        errors.push('run-directory-required');
    const roots = documents.filter((d) => d.kind === 'TestRun');
    const manifest = roots[0];
    if (roots.length !== 1 || !manifest || manifest.file.includes('/') || manifest.document.kind !== 'TestRun')
        return invalid([...errors, 'single-root-run-required']);
    if (errors.length)
        return invalid(errors);
    const run = manifest.document;
    const snapshots = new Map();
    for (const d of documents) {
        if (d.document.kind === 'TestRun')
            continue;
        const prefix = d.document.kind === 'ExecutionRecord' ? 'executions/' : d.document.kind === 'Evidence' ? 'evidence/' : 'snapshot/';
        if (!d.file.startsWith(prefix))
            return invalid(['unexpected-document-location:' + d.document.id]);
        if ('version' in d.document && d.digest) {
            const k = refKey({ id: d.document.id, version: d.document.version, digest: d.digest });
            if (snapshots.has(k))
                return invalid(['ambiguous-snapshot:' + d.document.id]);
            snapshots.set(k, d);
        }
    }
    const allPins = [
        ...run.plan.map((x) => x.testCase),
        ...(run.baseline?.requirements ?? []),
        ...(run.baseline?.acceptanceCriteria ?? []),
        ...(run.baseline?.qualityGatePolicy ? [run.baseline.qualityGatePolicy] : []),
    ];
    const snapshotsUsed = allPins.map((p) => snapshots.get(refKey(p))?.document);
    if (snapshotsUsed.some((d) => !d))
        return invalid(['missing-pinned-snapshot']);
    const cases = snapshotsUsed.filter((d) => d?.kind === 'TestCase');
    const criteria = snapshotsUsed.filter((d) => d?.kind === 'AcceptanceCriterion');
    const requirements = snapshotsUsed.filter((d) => d?.kind === 'Requirement');
    const policy = snapshotsUsed.find((d) => d?.kind === 'QualityGatePolicy');
    const casesById = new Map(cases.map((c) => [c.id, c]));
    const criteriaById = new Map(criteria.map((a) => [a.id, a]));
    const requirementsById = new Map(requirements.map((r) => [r.id, r]));
    const pinsById = new Map(allPins.map((p) => [p.id, p]));
    if (pinsById.size !== allPins.length)
        return invalid(['ambiguous-asset-version']);
    const matches = (r, type) => {
        const p = pinsById.get(r.id);
        return (!!p &&
            snapshots.get(refKey(p))?.document.kind === type &&
            (r.version === undefined || p.version === r.version) &&
            (r.digest === undefined || p.digest === r.digest));
    };
    if (cases.some((c) => c.covers.some((a) => !matches(a, 'AcceptanceCriterion'))) ||
        criteria.some((a) => !matches(a.requirement, 'Requirement')))
        return invalid(['incomplete-traceability-snapshot']);
    const records = new Map(documents
        .map((d) => d.document)
        .filter((d) => d.kind === 'ExecutionRecord')
        .map((d) => [key(d.testCase.id, d.configuration), d]));
    const evidence = new Map();
    for (const { document: e } of documents)
        if (e.kind === 'Evidence' && e.execution) {
            const group = evidence.get(e.execution.id) ?? [];
            group.push(e);
            evidence.set(e.execution.id, group);
        }
    const counts = Object.fromEntries(statuses.map((s) => [s, 0]));
    const rows = [];
    const candidates = [];
    const observations = [];
    let attempts = 0, retries = 0, missing = 0;
    for (const item of run.plan)
        for (const configuration of item.configurations) {
            const c = casesById.get(item.testCase.id);
            if (!c)
                return invalid(['missing-case-snapshot']);
            const e = records.get(key(c.id, configuration));
            if (!e)
                missing++;
            const status = e?.status ?? 'Not Run';
            counts[status]++;
            attempts += e?.attempts.length ?? 0;
            retries += Math.max(0, (e?.attempts.length ?? 0) - 1);
            const ev = (evidence.get(e?.id ?? '') ?? []).sort((a, b) => compareText(a.id, b.id));
            rows.push({
                caseId: c.id,
                version: c.version,
                configuration,
                executionId: e?.id ?? null,
                title: safeText(c.title),
                status,
                attempts: (e?.attempts ?? []).map((a) => ({
                    number: a.number,
                    status: a.status,
                    steps: a.steps.map((s) => ({
                        id: s.id,
                        title: safeText(s.title),
                        status: s.status,
                        assertions: (s.assertions ?? []).map((q) => ({ id: q.id, passed: q.passed })),
                    })),
                })),
                evidence: ev.map((v) => ({ id: v.id, type: v.type, nature: v.nature, classification: v.classification })),
            });
            if (e?.status === 'Failed') {
                const attempt = e.attempts.findLast((a) => a.status === 'Failed');
                const step = attempt?.steps.find((s) => s.assertions?.some((q) => !q.passed));
                const failed = step?.assertions?.find((q) => !q.passed);
                if (attempt && step && failed) {
                    observations.push({
                        id: 'candidate:' + e.id, caseId: c.id, configuration, step: step.id,
                        assertion: failed.id, expected: failed.expected, actual: failed.actual,
                    });
                    candidates.push({
                        id: 'candidate:' + e.id,
                        runId: run.id,
                        caseId: c.id,
                        executionId: e.id,
                        configuration,
                        attempt: attempt.number,
                        environment: run.environment.id,
                        criteria: c.covers.map((a) => a.id),
                        requirements: [...new Set(c.covers.flatMap((a) => criteriaById.get(a.id)?.requirement.id ?? []))],
                        steps: attempt.steps.map((s) => safeText(s.title)),
                        expected: safeText(failed.expected),
                        actual: safeText(failed.actual),
                        source: 'recorded-assertion-text-not-structured-values',
                        rootCause: null,
                        severity: null,
                        evidence: ev.filter((x) => x.attempt === undefined || x.attempt === attempt.number).map((x) => x.id),
                    });
                }
            }
        }
    const checks = [];
    const check = (id, ok, actual, expected, reason) => checks.push({ id, level: 'blocking', outcome: ok ? 'pass' : 'fail', actual, expected, reason });
    check('run:formal', run.purpose === 'formal', run.purpose, 'formal', '仅正式运行可放行');
    check('run:completed', run.state === 'completed', run.state, 'completed', '运行必须正常结束');
    check('run:plan', rows.length > 0, rows.length, '>0', '执行范围不能为空');
    check('run:records', missing === 0, missing, 0, '每个计划项都应有执行记录');
    const executed = rows.filter((r) => r.attempts.length > 0 && r.status !== 'Not Run' && r.status !== 'Skipped' && r.status !== 'Blocked').length;
    check('run:executed', executed > 0, executed, '>0', '至少有一个实际执行的计划项');
    const incomplete = counts.Error + counts.Blocked + counts['Not Run'];
    check('run:complete-slots', incomplete === 0, incomplete, 0, '执行错误、阻塞、未运行不得证明执行完整');
    const unapproved = snapshotsUsed.filter((d) => d && 'review' in d && d.review.status !== 'approved').length;
    check('run:approval', unapproved === 0, unapproved, 0, '以固定快照的审核状态为准');
    check('run:policy', !!policy, policy?.id ?? 'missing', 'pinned-policy', '必须能确定运行时的门禁策略');
    const tableCases = cases.filter(c => c.origin.importedFrom?.system === "local-table" || c.links?.some(l => l.system.startsWith("table-")));
    if (run.labels?.includes("supervised-table-core")) {
        const anchors = run.execution?.scripts?.filter(s => s.path === "table-core-binding.txt") ?? [];
        const pin = anchors[0];
        const actual = pin?.size && pin.size <= 2048 ? scan.inspectArtifact?.("", "table-core-binding.txt", 2048) : undefined;
        const bound = anchors.length === 1 && !!pin && actual?.status === "file" && actual.size === pin.size && actual.digest === pin.digest;
        check("run:table-core-policy-binding", bound, bound ? "verified" : "missing-or-mismatched", "verified", "运行须绑定实际留存的严格证据策略回执");
    }
    if (tableCases.length && run.purpose === "formal") {
        let unavailable = 0, missingTableEvidence = 0;
        for (const c of tableCases) {
            try {
                const bound = getTableReviewLink(c);
                const entry = c.automation?.entry;
                if (!bound || !entry ||
                    !run.execution?.scripts?.some(s => s.path === entry && s.digest === bound.scriptDigest) ||
                    !run.execution.scripts.some(s => s.path !== entry && s.digest === bound.configDigest)) {
                    unavailable++;
                    continue;
                }
                for (const row of rows.filter(r => r.caseId === c.id)) {
                    const cov = tableCoverage(bound.requiredAssertions, records.get(key(c.id, row.configuration)));
                    if (row.status !== "Passed" || cov.passed !== cov.required || cov.foreign)
                        unavailable++;
                    const attachments = evidence.get(row.executionId ?? "") ?? [];
                    const needed = row.status === "Failed" ? 2 : 1;
                    if (attachments.length !== needed || attachments.filter(a => a.description === TABLE_OBSERVATION && a.mediaType === "application/json").length !== 1 ||
                        (needed === 2 && attachments.filter(a => a.description === TABLE_FAILURE && a.mediaType === "image/png").length !== 1))
                        missingTableEvidence++;
                }
            }
            catch {
                unavailable++;
            }
        }
        check("run:table-evidence", missingTableEvidence === 0, missingTableEvidence, 0, "逐视口必须有固定观测，失败视口须有许可截图");
        check("run:table-required-assertions", unavailable === 0, unavailable, 0, "已审核表格预期必须在每个运行配置中有一一对应的实际通过断言，脚本和配置须一致");
    }
    if (run.labels?.includes('reviewed-dispatch-core')) {
        const declared = run.execution?.scripts?.filter(s => s.path === 'approved-dispatch-plan.txt') ?? [];
        const anchor = declared.length === 1 && declared[0] && scan.inspectArtifact?.('', 'approved-dispatch-plan.txt', 65536);
        const planBound = !!anchor && anchor.status === 'file' && anchor.size === declared[0]?.size && anchor.digest === declared[0]?.digest;
        const approvedRows = rows.length === 1 && rows.every(row => {
            const entries = evidence.get(row.executionId ?? '') ?? [];
            return entries.length === 1 && entries[0]?.description === reviewedDispatchEvidenceName && entries[0]?.attempt === 1 &&
                entries[0]?.mediaType === 'application/json' && entries[0]?.type === 'other' && entries[0]?.nature === 'derived';
        });
        const count = [...evidence.values()].flat().filter(e => e.run.id === run.id).length;
        check('run:reviewed-dispatch-plan', planBound, planBound ? 'verified' : 'missing-or-mismatched', 'verified', '运行须保留已批准的计划原字节');
        check('run:reviewed-dispatch-evidence', approvedRows && count === 1, count, 1, '仅允许本轮执行的一份逐断言合成观测');
    }
    if (run.execution?.reviewedApi) {
        const required = documents.filter((d) => d.kind === 'Evidence' && d.document.kind === 'Evidence' &&
            d.document.run.id === run.id && d.document.mediaType === 'application/json' &&
            d.document.description?.startsWith('Playwright 附件 reviewed-api-observations（')).length;
        check('run:reviewed-api-evidence', required === 1, required, 1, '正式 API 运行必须有经过完整性校验的结构化观测证据');
    }
    if (run.execution?.declarativeApi) {
        const digest = run.execution.declarativeApi.observationDigest;
        const row = rows[0];
        const attachments = documents.map((d) => d.document).filter((d) => d.kind === 'Evidence');
        const matches = matchesDeclarativeObservation(attachments, run.id, digest, row);
        check('run:declarative-api-evidence', matches, matches ? 1 : 0, 1, '必须有且仅有一份绑定到本次执行尝试、通过摘要校验的受限观测附件');
        check('run:declarative-api-result', rows.length === 1 && row?.status === 'Passed', row?.status ?? 'missing', 'Passed', '声明式 API 计划必须完整通过；缺失证据不能覆盖原始失败事实');
    }
    const webEvidence = run.execution?.declarativeWeb ? assessWebEvidence(run.id, run.configurations.map(c => c.id), rows, documents.map(d => d.document).filter((d) => d.kind === 'Evidence')) : undefined;
    if (webEvidence) {
        check('run:declarative-web-evidence', webEvidence.evidenceComplete, webEvidence.evidenceComplete ? 'complete' : 'missing-or-mismatched', 'complete', '每个视口须有本次尝试的唯一完整观测，失败视口还须保留本次原始截图');
        check('run:declarative-web-result', webEvidence.eligible && webEvidence.evidenceComplete, webEvidence.claims.filter(c => c.ready).length, run.configurations.length, '所有已批准视口必须分别执行并通过');
    }
    const critical = rows.filter((r) => casesById.get(r.caseId)?.priority === 'critical' && r.status !== 'Passed').length;
    check('run:critical', critical === 0, critical, 0, '关键业务用例必须全部通过');
    if (policy)
        checks.push(...evaluateRules(policy, {
            rows,
            cases: casesById,
            criteria: criteriaById,
            requirements: requirementsById,
            counts,
            ...(run.baseline?.defectLedger ? { ledger: run.baseline.defectLedger.snapshot } : {}),
        }));
    const reasons = checks.filter((c) => c.outcome === 'unknown' || (c.level === 'blocking' && c.outcome === 'fail')).map((c) => c.id);
    return {
        reportVersion: 1,
        valid: true,
        run: {
            id: run.id,
            purpose: run.purpose,
            state: run.state,
            environment: run.environment.id,
            stage: run.stage ?? null,
            defectLedger: run.baseline?.defectLedger
                ? {
                    source: run.baseline.defectLedger.snapshot.source,
                    version: run.baseline.defectLedger.snapshot.version,
                    asOf: run.baseline.defectLedger.snapshot.asOf,
                    digest: run.baseline.defectLedger.digest,
                }
                : null,
            startedAt: run.startedAt,
            finishedAt: run.finishedAt ?? null,
            revision: run.build?.revision ? safeText(run.build.revision) : null,
            ...(run.execution?.declarativeApi ? { declarativeApi: run.execution.declarativeApi } : {}),
            ...(run.execution?.declarativeWeb && webEvidence ? { declarativeWeb: { ...run.execution.declarativeWeb, views: webEvidence.claims } } : {}),
            ...(run.execution?.reviewedApi ? { reviewedApi: run.execution.reviewedApi } : {}),
        },
        evidenceInventory: evidenceInventory(documents.map((d) => d.document).filter((e) => e.kind === 'Evidence' && e.run.id === run.id)),
        summary: {
            planned: rows.length,
            caseCount: casesById.size,
            configurationCount: run.configurations.length,
            executed,
            attempts,
            retries,
            counts,
            passRate: rows.length ? counts.Passed / rows.length : 0,
        },
        automationOutcome: rows.length > 0 && counts.Passed === rows.length && run.state === 'completed' ? 'passed' : 'not-passed',
        gate: {
            outcome: reasons.length ? 'blocked' : 'passed',
            policy: run.baseline?.qualityGatePolicy ?? null,
            checks,
            reasons,
        },
        businessAcceptance: 'not-assessed',
        rows,
        candidates,
        candidateGroups: correlateCandidates(observations),
    };
}
