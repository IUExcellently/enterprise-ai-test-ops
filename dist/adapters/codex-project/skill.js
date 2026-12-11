import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, parse, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export const folders = { codex: '.agents', claude: '.claude', kiro: '.kiro', qoder: '.qoder' };
const marker = '.testops-managed-v2';
const legacy = '.testops-managed-v1';
export const skillNames = ['testops-web-sit', 'testops-project-explorer'];
export function isSkillName(value) { return skillNames.some(name => name === value); }
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
function regular(path, limit) {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const meta = fstatSync(fd);
        if (!meta.isFile() || meta.nlink !== 1 || meta.size > limit)
            throw Error('发现非受支持的文件；未更改。');
        return readFileSync(fd);
    }
    finally {
        closeSync(fd);
    }
}
export function projectSkill(tool, project, mode, dryRun, apply = false, skillName = 'testops-web-sit') {
    if (!isSkillName(skillName))
        throw Error('不支持的 Skill 名称');
    const packaged = fileURLToPath(new URL('../../../skills/' + skillName + '/SKILL.md', import.meta.url));
    const root = resolve(project);
    const relative = [folders[tool], 'skills', skillName, 'SKILL.md'].join('/');
    const target = join(root, relative), dir = dirname(target), parent = dirname(dir);
    const stamp = join(dir, marker);
    if (!lstatSync(root).isDirectory() || realpathSync(root) !== root || root === parse(root).root || root === realpathSync(homedir()))
        throw Error('需要既存项目的规范路径；不接受全局目录或符号链接。');
    const source = readFileSync(packaged), current = digest(source);
    const prefix = 'enterprise-ai-test-ops:v2:' + relative + '\n';
    const receipt = (...hashes) => Buffer.from(prefix + hashes.join('\n') + '\n');
    const result = (state) => ({ schemaVersion: 1, ok: state !== 'missing', tool, path: relative, state, runtimeDiscovery: 'unverified' });
    for (const path of [dirname(parent), parent, dir]) {
        const s = lstatSync(path, { throwIfNoEntry: false });
        if (s && !s.isDirectory())
            throw Error('目标路径存在链接或非目录；未更改。');
    }
    if (!lstatSync(dir, { throwIfNoEntry: false })) {
        if (mode !== 'install')
            return result(mode === 'status' ? 'missing' : 'absent');
        if (dryRun)
            return result('planned');
        for (const path of [dirname(parent), parent])
            if (!lstatSync(path, { throwIfNoEntry: false }))
                mkdirSync(path, { mode: 0o700 });
        if (realpathSync(parent) !== parent)
            throw Error('父路径已改变。');
        // 同目录下先完整暂存，避免中断留下无标记的活动 Skill。
        const stage = mkdtempSync(join(dirname(parent), '.testops-stage-'));
        try {
            writeFileSync(join(stage, marker), receipt(current), { mode: 0o600, flag: 'wx' });
            writeFileSync(join(stage, 'SKILL.md'), source, { mode: 0o600, flag: 'wx' });
            if (lstatSync(dir, { throwIfNoEntry: false }))
                throw Error('目标目录已出现；停止安装。');
            renameSync(stage, dir);
        }
        finally {
            rmSync(stage, { recursive: true, force: true });
        }
        return result('installed');
    }
    const names = readdirSync(dir);
    if (!names.includes('SKILL.md') || names.some(n => !['SKILL.md', marker, legacy].includes(n)))
        throw Error('目标目录缺少 Skill 或含未知文件；未更改。');
    const hash = digest(regular(target, 4 * 1024 * 1024));
    if (!names.includes(marker)) {
        if (names.includes(legacy)) {
            if (!regular(join(dir, legacy), 1024).equals(Buffer.from('enterprise-ai-test-ops:v1:' + relative + '\n')) || hash !== current)
                throw Error('旧标记没有摘要，无法证明文件未被修改；请使用原安装版本核验后卸载。');
        }
        else {
            if (hash !== current || mode === 'uninstall')
                throw Error('无安装标记；不覆盖、不卸载。');
            return result('present');
        }
    }
    let interrupted = false;
    if (names.includes(marker)) {
        const data = regular(stamp, 1024).toString('utf8');
        const hashes = data.slice(prefix.length, -1).split('\n');
        if (!data.startsWith(prefix) || !data.endsWith('\n') || hashes.length > 2 || !hashes.every(h => /^[0-9a-f]{64}$/.test(h)) || !hashes.includes(hash))
            throw Error('标记无效或 Skill 已被修改；未更改。');
        interrupted = hashes.length === 2;
        if (names.includes(legacy) && !regular(join(dir, legacy), 1024).equals(Buffer.from('enterprise-ai-test-ops:v1:' + relative + '\n')))
            throw Error('旧标记不匹配；未更改。');
    }
    if (mode === 'status')
        return result(hash === current ? 'present' : 'outdated');
    if (mode === 'uninstall') {
        if (!apply || dryRun)
            return result('removal-planned');
        if (realpathSync(dir) !== dir)
            throw Error('父路径已改变。');
        unlinkSync(target);
        for (const name of [marker, legacy])
            if (names.includes(name))
                unlinkSync(join(dir, name));
        rmdirSync(dir);
        return result('removed');
    }
    if (!interrupted && hash === current && names.includes(marker) && !names.includes(legacy))
        return result('present');
    if (dryRun)
        return result(hash === current ? 'migration-planned' : 'upgrade-planned');
    if (realpathSync(dir) !== dir)
        throw Error('父路径已改变。');
    const stage = mkdtempSync(join(dirname(parent), '.testops-stage-'));
    try {
        function replace(name, bytes) {
            const tmp = join(stage, name);
            writeFileSync(tmp, bytes, { mode: 0o600, flag: 'wx' });
            renameSync(tmp, join(dir, name));
        }
        // 更新前临时记录两份可验证内容；任一原子替换后被中断，重试仍可识别。
        if (hash !== current) {
            replace(marker, receipt(hash, current));
            replace('SKILL.md', source);
        }
        replace(marker, receipt(current));
        if (names.includes(legacy))
            unlinkSync(join(dir, legacy));
    }
    finally {
        rmSync(stage, { recursive: true, force: true });
    }
    return result(hash === current ? 'migrated' : 'upgraded');
}
export function codexSkill(project, mode, dryRun) { return projectSkill('codex', project, mode, dryRun); }
