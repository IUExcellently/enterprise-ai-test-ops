import { closeSync, constants, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, writeFileSync, unlinkSync, rmdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const folders = { codex: '.agents', claude: '.claude', kiro: '.kiro', qoder: '.qoder' };
const marker = '.testops-managed-v1';
const packaged = fileURLToPath(new URL('../../../skills/testops-web-sit/SKILL.md', import.meta.url));
export function projectSkill(tool, project, mode, dryRun, apply = false) {
    const segments = [folders[tool], 'skills', 'testops-web-sit'];
    const relative = [...segments, 'SKILL.md'].join('/');
    const ownership = Buffer.from('enterprise-ai-test-ops:v1:' + relative + '\n');
    const root = resolve(project);
    if (!lstatSync(root).isDirectory() || realpathSync(root) !== root || root === parse(root).root || root === realpathSync(homedir()))
        throw Error('需要既存项目的规范路径；不接受全局目录或符号链接。');
    const source = readFileSync(packaged);
    function inspect() {
        let dir = root;
        const dirs = [];
        for (const segment of segments) {
            dir = join(dir, segment);
            const s = lstatSync(dir, { throwIfNoEntry: false });
            if (s && !s.isDirectory())
                throw Error('目标路径存在链接或非目录；未覆盖。');
            if (!s)
                dirs.push(dir);
        }
        const target = join(dir, 'SKILL.md');
        const receipt = join(dir, marker);
        const stamp = lstatSync(receipt, { throwIfNoEntry: false });
        if (stamp && (!stamp.isFile() || stamp.nlink !== 1 || stamp.size !== ownership.length || !readFileSync(receipt).equals(ownership)))
            throw Error('已有不匹配的安装标记；未更改。');
        const s = lstatSync(target, { throwIfNoEntry: false });
        if (!dirs.includes(dir) && (!s || readdirSync(dir).some(name => name !== 'SKILL.md' && name !== marker)))
            throw Error('目标 Skill 目录已有其他内容或缺少受管文件；不会接管。');
        if (s) {
            if (!s.isFile() || s.nlink !== 1 || s.size !== source.length)
                throw Error('已有 Skill 不匹配；未覆盖。');
            const fd = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
            try {
                const meta = fstatSync(fd);
                if (!meta.isFile() || meta.size !== source.length || !source.equals(readFileSync(fd)))
                    throw Error('已有 Skill 不匹配；未覆盖。');
            }
            finally {
                closeSync(fd);
            }
        }
        return { dirs, target, present: !!s, owned: !!stamp, receipt };
    }
    const { dirs, target, present, owned, receipt } = inspect();
    if (!present && mode === 'install' && !dryRun) {
        for (const d of dirs) {
            if (realpathSync(dirname(d)) !== dirname(d))
                throw Error('父路径已改变。');
            mkdirSync(d, { mode: 0o700 });
        }
        if (realpathSync(dirname(target)) !== dirname(target))
            throw Error('父路径已改变。');
        writeFileSync(target, source, { mode: 0o600, flag: 'wx' });
        writeFileSync(receipt, ownership, { mode: 0o600, flag: 'wx' });
    }
    if (mode === 'uninstall' && present) {
        if (!owned)
            throw Error('没有本安装器的标记；不卸载。');
        if (apply && !dryRun) {
            inspect();
            if (realpathSync(dirname(target)) !== dirname(target))
                throw Error('父路径已改变。');
            unlinkSync(target);
            unlinkSync(receipt);
            rmdirSync(dirname(target));
        }
    }
    const state = mode === 'uninstall' ? (present ? (apply && !dryRun ? 'removed' : 'removal-planned') : 'absent') : present ? 'present' : mode === 'status' ? 'missing' : dryRun ? 'planned' : 'installed';
    return { schemaVersion: 1, ok: state !== 'missing', tool, path: relative, state, runtimeDiscovery: 'unverified' };
}
export function codexSkill(project, mode, dryRun) { return projectSkill('codex', project, mode, dryRun); }
