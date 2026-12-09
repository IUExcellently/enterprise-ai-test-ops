import { checkCollection } from './collection.js';
import { contentDigest } from './digest.js';
import { checkDocumentRules } from './document-rules.js';
import { compareText, issue, sortIssues } from './issues.js';
import { KIND_INFO } from './kinds.js';
import { formatOfPath, parseAssetBytes } from './parse.js';
import { listReferences } from './references.js';
import { createSchemaValidator } from './schema.js';
let sharedValidator;
/** Schema 编译有一定开销，进程内只编译一次。 */
function schemaValidator() {
    sharedValidator ??= createSchemaValidator();
    return sharedValidator;
}
/**
 * 校验入口（design D11）。单文件模式只做解析、Schema 与文档内规则，引用一律不检查；
 * 集合模式把扫描范围视为完整的引用范围，再做集合规则。结果与输入顺序无关。
 */
export function validateAssets(scan) {
    const issues = [...scan.issues];
    const valid = [];
    let documents = 0;
    let validDocuments = 0;
    const entries = [...scan.entries].sort((a, b) => compareText(a.path, b.path));
    for (const entry of entries) {
        const format = formatOfPath(entry.path);
        if (!format)
            continue;
        const parsed = parseAssetBytes(entry.bytes, entry.path, format);
        if (!parsed.ok) {
            issues.push(...parsed.issues);
            continue;
        }
        documents += 1;
        const checked = schemaValidator()(parsed.value, entry.path);
        if (!checked.ok) {
            issues.push(...checked.issues);
            continue;
        }
        const ruleIssues = checkDocumentRules(checked.document, entry.path);
        issues.push(...ruleIssues, ...fileNameIssues(entry.path, checked.document));
        if (ruleIssues.length === 0)
            validDocuments += 1;
        const doc = checked.document;
        valid.push({
            file: entry.path,
            kind: checked.kind,
            document: doc,
            ...(KIND_INFO[checked.kind].versioned ? { digest: contentDigest(doc) } : {}),
        });
    }
    let references;
    if (scan.mode === 'collection') {
        const result = checkCollection(valid);
        issues.push(...result.issues);
        references = { checked: true, ...result.references, notChecked: 0 };
    }
    else {
        let total = 0;
        let external = 0;
        for (const d of valid) {
            const refs = listReferences(d.document);
            total += refs.references.length;
            external += refs.externalLinks.length;
        }
        references = { checked: false, total, resolved: 0, unresolved: 0, notChecked: total, external };
    }
    const sorted = sortIssues(issues);
    const count = (s) => sorted.filter((i) => i.severity === s).length;
    const byKind = {};
    for (const kind of [...new Set(valid.map((d) => d.kind))].sort(compareText)) {
        byKind[kind] = valid.filter((d) => d.kind === kind).length;
    }
    const errors = count('error');
    return {
        mode: scan.mode,
        ok: errors === 0,
        summary: { files: scan.files, documents, validDocuments, byKind, errors, warnings: count('warning'), infos: count('info') },
        references,
        issues: sorted,
    };
}
/** 文件名约定：<id>.<扩展名> 或 <id>@<version>.<扩展名>（design D9）。不符合只报警告。 */
function fileNameIssues(path, doc) {
    const base = path.slice(path.lastIndexOf('/') + 1).replace(/\.(ya?ml|json)$/, '');
    const allowed = [doc.id];
    if ('version' in doc)
        allowed.push(`${doc.id}@${doc.version}`);
    if (allowed.includes(base))
        return [];
    return [
        issue('warning', 'file-name-mismatch', path, `文件名建议为 ${allowed.map((a) => `${a}.yaml`).join(' 或 ')}`, { assetId: doc.id }),
    ];
}
