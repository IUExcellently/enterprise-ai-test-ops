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
    return indexAssets(scan).report;
}
/** 校验并返回通过了 Schema 校验的文档，供执行等能力读取资产内容与摘要。报告与 validateAssets 完全相同。 */
export function indexAssets(scan) {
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
        issues.push(...result.issues, ...checkEvidenceFiles(valid, scan));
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
        for (const d of valid.filter((v) => v.kind === 'Evidence')) {
            issues.push(issue('info', 'evidence-file-not-checked', d.file, '单文件模式不检查证据文件', { assetId: d.document.id }));
        }
    }
    const sorted = sortIssues(issues);
    const count = (s) => sorted.filter((i) => i.severity === s).length;
    const byKind = {};
    for (const kind of [...new Set(valid.map((d) => d.kind))].sort(compareText)) {
        byKind[kind] = valid.filter((d) => d.kind === kind).length;
    }
    const errors = count('error');
    const report = {
        mode: scan.mode,
        ok: errors === 0,
        summary: { files: scan.files, documents, validDocuments, byKind, errors, warnings: count('warning'), infos: count('info') },
        references,
        issues: sorted,
    };
    return { report, documents: valid };
}
/**
 * 证据文件完整性（asset-validation "证据文件完整性"）：文件存在、是运行目录内的普通文件，大小与 SHA-256 与元数据一致。
 * 找不到所属运行时不在这里重复报错：悬空的运行引用已由集合规则报告。
 */
function checkEvidenceFiles(valid, scan) {
    const evidence = valid.filter((d) => d.kind === 'Evidence');
    if (evidence.length === 0)
        return [];
    const inspect = scan.inspectArtifact;
    if (!inspect) {
        return evidence.map((d) => issue('info', 'evidence-file-not-checked', d.file, '资产来源未提供文件访问，证据文件未检查', { assetId: d.document.id }));
    }
    const runFiles = new Map();
    for (const d of valid)
        if (d.kind === 'TestRun')
            runFiles.set(d.document.id, d.file);
    const issues = [];
    for (const d of evidence) {
        const ev = d.document;
        const runFile = runFiles.get(ev.run.id);
        if (runFile === undefined)
            continue;
        const runDir = runFile.includes('/') ? runFile.slice(0, runFile.lastIndexOf('/')) : '';
        const at = { pointer: '/location/path', assetId: ev.id };
        const result = inspect(runDir, ev.location.path);
        if (result.status === 'missing') {
            issues.push(issue('error', 'evidence-file-missing', d.file, `证据文件不存在：${ev.location.path}`, at));
        }
        else if (result.status === 'invalid') {
            issues.push(issue('error', 'evidence-file-invalid', d.file, `证据文件不合法（${result.reason}）：${ev.location.path}`, at));
        }
        else if (result.size !== ev.size || result.digest !== ev.digest) {
            const what = result.size !== ev.size ? `大小为 ${result.size} 字节，元数据记录为 ${ev.size}` : 'SHA-256 与元数据不一致';
            issues.push(issue('error', 'evidence-file-mismatch', d.file, `证据文件${what}：${ev.location.path}`, at));
        }
    }
    return issues;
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
