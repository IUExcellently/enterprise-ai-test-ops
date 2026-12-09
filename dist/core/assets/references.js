import { pointerOf } from './issues.js';
/**
 * 列出文档中的全部引用及其应指向的种类。引用方向始终是下游指向上游（design D5），
 * 反向关系由调用方在查询时建立索引，不写回资产。
 */
export function listReferences(doc) {
    const references = [];
    const add = (expectedKind, ref, ...path) => {
        if (!ref)
            return;
        references.push({
            pointer: pointerOf(...path),
            expectedKind,
            id: ref.id,
            ...(ref.version === undefined ? {} : { version: ref.version }),
            ...(ref.digest === undefined ? {} : { digest: ref.digest }),
        });
    };
    switch (doc.kind) {
        case 'Requirement':
            add('Requirement', doc.parent, 'parent');
            break;
        case 'AcceptanceCriterion':
            add('Requirement', doc.requirement, 'requirement');
            break;
        case 'TestCase':
            doc.covers.forEach((r, i) => add('AcceptanceCriterion', r, 'covers', i));
            break;
        case 'QualityGatePolicy':
            break;
        case 'TestRun':
            doc.plan.forEach((p, i) => add('TestCase', p.testCase, 'plan', i, 'testCase'));
            add('QualityGatePolicy', doc.baseline?.qualityGatePolicy, 'baseline', 'qualityGatePolicy');
            doc.baseline?.requirements?.forEach((r, i) => add('Requirement', r, 'baseline', 'requirements', i));
            doc.baseline?.acceptanceCriteria?.forEach((r, i) => add('AcceptanceCriterion', r, 'baseline', 'acceptanceCriteria', i));
            break;
        case 'ExecutionRecord':
            add('TestRun', doc.run, 'run');
            add('TestCase', doc.testCase, 'testCase');
            break;
        case 'Evidence':
            add('TestRun', doc.run, 'run');
            add('ExecutionRecord', doc.execution, 'execution');
            break;
        case 'Defect':
            doc.foundIn?.forEach((f, i) => {
                add('TestRun', f.run, 'foundIn', i, 'run');
                add('ExecutionRecord', f.execution, 'foundIn', i, 'execution');
            });
            doc.evidence?.forEach((r, i) => add('Evidence', r, 'evidence', i));
            add('TestCase', doc.testCase, 'testCase');
            add('Requirement', doc.requirement, 'requirement');
            if (doc.verification) {
                add('TestRun', doc.verification.run, 'verification', 'run');
                add('ExecutionRecord', doc.verification.execution, 'verification', 'execution');
            }
            add('Defect', doc.duplicateOf, 'duplicateOf');
            break;
    }
    const externalLinks = [];
    const links = 'links' in doc && doc.links ? doc.links : [];
    links.forEach((link, i) => externalLinks.push({ pointer: pointerOf('links', i), link }));
    if ('origin' in doc && doc.origin.importedFrom)
        externalLinks.push({ pointer: pointerOf('origin', 'importedFrom'), link: doc.origin.importedFrom });
    return { references, externalLinks };
}
