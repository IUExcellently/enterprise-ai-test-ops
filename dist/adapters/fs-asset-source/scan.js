import { lstatSync, readdirSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { createArtifactInspector } from './artifacts.js';
import { compareText, formatOfPath, LIMITS } from '../../core/assets/index.js';
/** 目标路径本身不可用：属于用法错误，由调用方转换为退出码 2。 */
export class ScanTargetError extends Error {
    reason;
    constructor(reason, message) {
        super(message);
        this.reason = reason;
        this.name = 'ScanTargetError';
    }
}
/** 目录扫描时跳过的目录：隐藏目录、依赖目录，以及存放证据文件本身的 artifacts 目录（design D9）。 */
function isSkippedDirectory(name) {
    return name.startsWith('.') || name === 'node_modules' || name === 'artifacts';
}
const issueAt = (severity, code, file, message) => ({ severity, code, file, message });
/**
 * 从文件系统读取资产，实现核心层的 AssetScan 端口。只读，不跟随符号链接，不访问网络。
 * 目标是文件时进入单文件模式，是目录时进入集合模式；报告中的路径一律相对于目标目录，避免泄露本机绝对路径。
 */
export function scanAssetPath(target) {
    let real;
    let stats;
    try {
        // 用户显式给出的目标允许是符号链接，先解析成真实路径；目录内部的符号链接一律不跟随
        real = realpathSync(target);
        stats = statSync(real);
    }
    catch {
        throw new ScanTargetError('not-found', `路径不存在或无法访问：${target}`);
    }
    if (stats.isFile()) {
        if (!formatOfPath(real)) {
            throw new ScanTargetError('unsupported-extension', `不支持的文件类型：${target}（只支持 .yaml、.yml、.json）`);
        }
        const name = basename(real);
        if (stats.size > LIMITS.maxFileBytes) {
            return {
                mode: 'file',
                entries: [],
                files: 1,
                issues: [issueAt('error', 'limit-file-size', name, `文件大小 ${stats.size} 字节，超过上限 ${LIMITS.maxFileBytes} 字节，未解析`)],
            };
        }
        const read = readEntry(real, name);
        return { mode: 'file', entries: read.entry ? [read.entry] : [], files: 1, issues: read.issue ? [read.issue] : [] };
    }
    if (!stats.isDirectory())
        throw new ScanTargetError('unsupported-type', `目标既不是文件也不是目录：${target}`);
    // 集合模式额外提供证据文件检查器；扫描本身仍跳过 artifacts/ 目录，不把证据当作资产解析
    return { ...scanDirectory(real), inspectArtifact: createArtifactInspector(real) };
}
function readEntry(absolute, relative) {
    try {
        return { entry: { path: relative, bytes: readFileSync(absolute) } };
    }
    catch (error) {
        const code = error instanceof Error && 'code' in error ? String(error.code) : 'UNKNOWN';
        return { issue: issueAt('error', 'file-unreadable', relative, `无法读取文件（${code}）`) };
    }
}
/** 深度优先、按名称码点顺序遍历，用显式栈代替递归。遇到上限时停止扫描并报错，结果不会通过。 */
function scanDirectory(root) {
    const entries = [];
    const issues = [];
    let files = 0;
    let totalBytes = 0;
    const stack = [{ abs: root, rel: '', depth: 0 }];
    while (stack.length > 0) {
        const dir = stack.pop();
        let names;
        try {
            names = readdirSync(dir.abs).sort(compareText);
        }
        catch (error) {
            const code = error instanceof Error && 'code' in error ? String(error.code) : 'UNKNOWN';
            issues.push(issueAt('error', 'file-unreadable', dir.rel, `无法读取目录（${code}）`));
            continue;
        }
        const subdirs = [];
        for (const name of names) {
            const abs = join(dir.abs, name);
            const rel = dir.rel === '' ? name : `${dir.rel}/${name}`;
            let st;
            try {
                st = lstatSync(abs);
            }
            catch {
                issues.push(issueAt('error', 'file-unreadable', rel, '无法读取文件信息'));
                continue;
            }
            if (st.isSymbolicLink()) {
                issues.push(issueAt('warning', 'symlink-skipped', rel, '跳过符号链接，校验不跟随链接，避免读取目标目录之外的文件'));
                continue;
            }
            if (st.isDirectory()) {
                if (isSkippedDirectory(name))
                    continue;
                if (dir.depth + 1 > LIMITS.maxDirectoryDepth) {
                    issues.push(issueAt('error', 'limit-directory-depth', rel, `目录深度超过 ${LIMITS.maxDirectoryDepth} 层，已停止扫描`));
                    return { mode: 'collection', entries, issues, files };
                }
                subdirs.push({ abs, rel, depth: dir.depth + 1 });
                continue;
            }
            if (!st.isFile() || !formatOfPath(name))
                continue;
            files += 1;
            if (files > LIMITS.maxFiles) {
                issues.push(issueAt('error', 'limit-files', '', `资产文件超过 ${LIMITS.maxFiles} 个，已停止扫描`));
                return { mode: 'collection', entries, issues, files: files - 1 };
            }
            if (st.size > LIMITS.maxFileBytes) {
                issues.push(issueAt('error', 'limit-file-size', rel, `文件大小 ${st.size} 字节，超过上限 ${LIMITS.maxFileBytes} 字节，未解析`));
                continue;
            }
            totalBytes += st.size;
            if (totalBytes > LIMITS.maxTotalBytes) {
                issues.push(issueAt('error', 'limit-total-size', '', `累计读取超过 ${LIMITS.maxTotalBytes} 字节，已停止扫描`));
                return { mode: 'collection', entries, issues, files };
            }
            const read = readEntry(abs, rel);
            if (read.entry)
                entries.push(read.entry);
            if (read.issue)
                issues.push(read.issue);
        }
        // 逆序入栈，保证按名称顺序出栈
        for (const s of subdirs.reverse())
            stack.push(s);
    }
    return { mode: 'collection', entries, issues, files };
}
