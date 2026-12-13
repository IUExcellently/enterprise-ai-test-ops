import { createHash } from 'node:crypto';
import { parseAssetBytes } from '../assets/parse.js';
import { createSchemaValidator } from '../assets/schema.js';
import { designOfflineControlCards } from './control-design-cards.js';
import { prepareDefensiveReview } from './index.js';
const hash = (data) => createHash('sha256').update(data).digest('hex');
const fail = () => { throw new Error('无效的离线防御用例导入材料'); };
/** 将合成清单中声明存在的控制映射为待审手工用例。只读，不采集材料、不授予执行权限。 */
export function buildDefensiveCaseDrafts(input, createdAt) {
    if (!(input instanceof Uint8Array) || input.byteLength > 16384 || typeof createdAt !== 'string' ||
        !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(createdAt) ||
        !Number.isFinite(Date.parse(createdAt)))
        return fail();
    const utc = new Date(createdAt).toISOString();
    if (utc !== createdAt && utc.replace('.000Z', 'Z') !== createdAt)
        return fail();
    const parsed = parseAssetBytes(input, 'control-inventory.json', 'json');
    if (!parsed.ok)
        return fail();
    const json = JSON.stringify(parsed.value);
    const plan = prepareDefensiveReview(json);
    const design = designOfflineControlCards(json);
    const inputDigest = 'sha256:' + hash(input);
    const validate = createSchemaValidator();
    const cases = plan.checks.filter(c => c.applicability === 'in-scope').map(c => {
        const card = design.cards.find(row => row.control === c.control);
        const testCase = {
            schemaVersion: 1, kind: 'TestCase', version: 1,
            id: 'tc-defense-' + hash(inputDigest + '\n' + c.control + '\n' + utc).slice(0, 24),
            title: '人工复核：' + c.instruction, testType: 'manual', priority: 'medium',
            description: '补充设计草案；源清单的适用性和待审核预期不构成控制已执行或已生效的事实。',
            covers: [], labels: ['defensive-review', c.control],
            preconditions: ['由独立审核人确认材料来源、业务预期与审核范围。'],
            steps: [{ id: 'review-control', action: card?.verification ?? c.instruction,
                    expected: card?.objective ?? '按已审核业务要求评估此控制；未提供预期时留待人工确认。' }],
            automation: { status: 'none' },
            origin: { method: 'imported', createdBy: { type: 'program', id: 'defensive-case-import' },
                createdAt: utc, importedFrom: { system: 'defensive-inventory', key: inputDigest } },
            links: [{ system: 'declared-source', key: plan.sourceDigest }, { system: 'declared-inventory', key: plan.inventoryDigest },
                { system: 'defensive-control', key: c.control }, ...(c.artifactDigest ? [{ system: 'declared-artifact', key: c.artifactDigest }] : [])],
            review: { status: 'draft' },
        };
        if (!validate(testCase, 'defensive-test-case').ok)
            return fail();
        return testCase;
    });
    return { kind: 'DefensiveCaseDraftImport', version: 1, inputDigest, sourceDigest: plan.sourceDigest,
        inventoryDigest: plan.inventoryDigest, cases, unknown: plan.checks.filter(c => c.applicability === 'unknown').map(c => c.control),
        reportedAbsent: plan.checks.filter(c => c.applicability === 'reported-absent').map(c => c.control),
        executionStatus: 'Not Run', executionAuthorized: false, formalEvidenceCount: 0, formalGate: null };
}
