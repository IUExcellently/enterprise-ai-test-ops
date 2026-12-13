import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync } from 'node:fs';
import { posix } from 'node:path';
import { commitId, recommendRegression, safeRelative } from '../../core/assessment/change-impact.js';
import { readPinnedSourceBlob } from './changes.js';
const invalid = () => { throw new Error('invalid-source-impact'); };
const obj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const keys = (v, names) => Object.keys(v).length === names.length && names.every(k => Object.hasOwn(v, k));
// 使用 Node 内置模块解析器，只构造模块，从不链接、求值、运行源文件或加载被分析项目的配置。
const parser = [
    "const fs=require('node:fs'), vm=require('node:vm'), mod=require('node:module');",
    "const rows=JSON.parse(fs.readFileSync(0,'utf8'));",
    "const parsed=rows.map(({path,text})=>{try {",
    "const code=/\\.(?:ts|mts)$/.test(path)?mod.stripTypeScriptTypes(text):text;",
    "const m=new vm.SourceTextModule(code);const imports=m.moduleRequests?m.moduleRequests.map(r=>r.specifier):m.dependencySpecifiers;",
    "if(imports.length>256)return {imports:[],unknown:true};",
    "return {imports:imports.filter(s=>s.length<=256&&s.startsWith('.')),unknown:imports.some(s=>!s.startsWith('.')||s.length>256)||/\\b(?:require|import)\\s*\\(/.test(code)};",
    "}catch{return {imports:[],unknown:true}}});process.stdout.write(JSON.stringify(parsed));"
].join('\n');
function readSources(root, target, files) {
    let total = 0;
    return files.map(path => {
        const blob = readPinnedSourceBlob(root, target, path, Math.min(96 * 1024, 512 * 1024 - total));
        total += Buffer.byteLength(blob.text);
        return { path, ...blob };
    });
}
export function analyzeRegressionSources(root, diff, input) {
    if (!commitId(diff.target) || !obj(input) || !keys(input, ['version', 'base', 'target', 'sources', 'cases']) || input.version !== 1 ||
        input.base !== diff.base || input.target !== diff.target || !Array.isArray(input.sources) || input.sources.length === 0 || input.sources.length > 32 ||
        !Array.isArray(input.cases) || input.cases.length === 0 || input.cases.length > 128)
        return invalid();
    const files = input.sources.map((v) => safeRelative(v) && /\.(?:ts|mts|js|mjs)$/.test(v) ? v : invalid());
    if (new Set(files).size !== files.length)
        return invalid();
    const entries = input.cases.map((r) => {
        if (!obj(r) || !keys(r, ['caseId', 'entry', 'critical']) || typeof r.caseId !== 'string' || !/^tc-[a-z0-9][a-z0-9-]{0,95}$/.test(r.caseId) || !safeRelative(r.entry) || !files.includes(r.entry) || typeof r.critical !== 'boolean')
            return invalid();
        return { caseId: r.caseId, entry: r.entry, critical: r.critical };
    });
    const sources = readSources(root, diff.target, files);
    const output = spawnSync(process.execPath, ['--no-warnings', '--experimental-vm-modules', '-e', parser], { cwd: realpathSync(root),
        input: JSON.stringify(sources.map(({ path, text }) => ({ path, text }))), encoding: 'utf8', env: {}, maxBuffer: 1024 * 1024, timeout: 5000, shell: false });
    if (output.error || output.status !== 0)
        return invalid();
    const parsed = JSON.parse(output.stdout);
    if (parsed.length !== sources.length)
        return invalid();
    const edges = [], unresolved = new Set();
    for (let i = 0; i < sources.length; i++) {
        const from = sources[i].path, item = parsed[i];
        if (item.unknown)
            unresolved.add(from);
        for (const spec of new Set(item.imports)) {
            const rel = posix.join(posix.dirname(from), spec);
            const candidates = [...new Set([rel, rel.replace(/\.js$/, '.ts'), rel.replace(/\.mjs$/, '.mts'), ...['.js', '.ts', '.mts', '.mjs', '/index.js', '/index.ts'].map(ext => rel + ext)])].filter(x => files.includes(x));
            if (candidates.length !== 1) {
                unresolved.add(from);
                continue;
            }
            edges.push({ from, to: candidates[0], basis: 'static-esm-relative-candidate' });
        }
    }
    const cases = entries.map(r => {
        const seen = new Set([r.entry]), queue = [r.entry];
        for (let i = 0; i < queue.length; i++)
            for (const edge of edges)
                if (edge.from === queue[i] && !seen.has(edge.to)) {
                    seen.add(edge.to);
                    queue.push(edge.to);
                }
        return { caseId: r.caseId, critical: r.critical, direct: [r.entry], dependencies: queue.slice(1) };
    });
    const rec = recommendRegression(diff, { version: 1, base: diff.base, target: diff.target, cases });
    const tasks = rec.recommendations.map(r => ({ caseId: r.caseId, priority: r.priority === 'optional' ? 'manual-review' : r.priority,
        reason: r.priority === 'optional' ? 'partial-source-analysis' : r.reason, matchedPaths: [...r.direct, ...r.dependencies], review: 'pending',
        dispatched: false, formalRunId: null }));
    const facts = { base: diff.base, target: diff.target, sources: sources.map(({ path, oid }) => ({ path, oid })), edges,
        unresolvedSources: [...unresolved].sort(), unknownChangedPaths: rec.unknownPaths, tasks };
    return { ...facts, version: 1, kind: 'source-regression-draft', digest: 'sha256:' + createHash('sha256').update(JSON.stringify(facts)).digest('hex'),
        limitations: ['selected-target-blobs-only', 'static-esm-only', 'dynamic-type-and-runtime-links-not-proven'], completeCoverage: false,
        executionAuthorized: false, dispatchCount: 0 };
}
