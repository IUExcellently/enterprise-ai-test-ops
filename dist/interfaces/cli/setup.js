import { constants, accessSync, statSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { parseArgs } from 'node:util';
import { folders, projectSkill, isSkillName } from '../../adapters/codex-project/skill.js';
import { diagnose, initialize } from '../../adapters/local-bootstrap/project.js';
import { ExitCode } from '../../shared/exit-codes.js';
const usage = 'testops setup --project <既存项目目录> --tool codex|claude|kiro|qoder [--skill testops-web-sit|testops-project-explorer] [--profile core|web] [--dry-run|--apply] [--json]';
const binaries = { codex: 'codex', claude: 'claude', kiro: 'kiro-cli', qoder: 'qodercli' };
// 仅检查文件元数据；不执行 PATH 中的程序、项目脚本或包管理器。
function onPath(name) {
    const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
    return (process.env.PATH ?? '').split(delimiter).filter(p => isAbsolute(p)).some(p => extensions.some(ext => {
        const file = join(p, name + ext);
        try {
            if (!statSync(file).isFile())
                return false;
            accessSync(file, constants.X_OK);
            return true;
        }
        catch {
            return false;
        }
    }));
}
export function runSetup(argv, ctx, io) {
    let project, selected, tool, profile, apply, json;
    try {
        const { values, tokens } = parseArgs({ args: [...argv], tokens: true, options: {
                project: { type: 'string' }, tool: { type: 'string' }, skill: { type: 'string' }, profile: { type: 'string' }, apply: { type: 'boolean' },
                'dry-run': { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }
            } });
        if (values.help) {
            io.stdout(usage + '\n默认只读。仅接入已安装 CLI，不安装软件或启动浏览器。\n');
            return ExitCode.Success;
        }
        const keys = tokens.filter(t => t.kind === 'option').map(t => t.name);
        if (new Set(keys).size !== keys.length || !values.project?.trim() || !values.tool || !Object.hasOwn(folders, values.tool) ||
            (values.profile !== undefined && values.profile !== 'core' && values.profile !== 'web') || (values.apply && values['dry-run']))
            throw Error();
        project = values.project;
        const requested = values.skill ?? 'testops-web-sit';
        if (!isSkillName(requested))
            throw Error();
        selected = requested;
        tool = values.tool;
        profile = values.profile ?? 'core';
        apply = !!values.apply;
        json = !!values.json;
    }
    catch {
        io.stderr('用法：' + usage + '\n');
        return ExitCode.Usage;
    }
    const steps = [];
    function step(id, fn) {
        try {
            const result = fn();
            steps.push({ id, ok: true, result });
            return result;
        }
        catch (e) {
            steps.push({ id, ok: false, error: e instanceof Error ? e.message : '操作失败' });
            return undefined;
        }
    }
    const init = step('init-preview', () => initialize(project, true));
    const skill = step('skill-preview', () => projectSkill(tool, project, 'install', true, false, selected));
    const doctor = step('doctor-before', () => diagnose(project, profile));
    const binary = binaries[tool];
    const runtime = { node: process.version, npmExecutableOnPath: onPath('npm'), hostExecutable: binary, hostExecutableOnPath: onPath(binary), hostInvocation: 'unverified', browserLaunch: 'unverified' };
    const blockers = [];
    if (!init || !skill || !doctor)
        blockers.push('预检失败，请先检查对应步骤。');
    if (profile === 'web' && doctor?.checks.some(c => c.id === 'playwright-manifest' && c.status !== 'ready'))
        blockers.push('web 模式缺少项目本地 @playwright/test；请按项目流程安装后重试。');
    const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
    if (major < 22 || (major === 22 && minor < 12))
        blockers.push('需要 Node.js 22.12.0 或更新版本。');
    // 宿主 CLI 不在 PATH 不等同于 IDE 未安装；仅报告，不据此声称宿主已识别。
    if (apply && blockers.length === 0) {
        if (!step('init-apply', () => initialize(project, false)))
            blockers.push('初始化中断；保留现场。');
        else if (!step('skill-apply', () => projectSkill(tool, project, 'install', false, false, selected)))
            blockers.push('Skill 写入中断；保留已初始化的测试区。');
        else {
            const after = step('doctor-after', () => diagnose(project, profile));
            const installed = step('skill-status', () => projectSkill(tool, project, 'status', false, false, selected));
            if (after?.checks.find(c => c.id === 'project')?.status !== 'ready' || installed?.state !== 'present')
                blockers.push('写入后回读未通过。');
        }
    }
    const next = blockers.length ? '查看失败步骤，保留已有文件，修复冲突后重新预演。' : apply ? '在宿主中核验 Skill 发现与调用。' : '确认范围后用相同参数加 --apply 执行。';
    const report = { schemaVersion: 1, version: ctx.version, ok: blockers.length === 0, mode: apply ? 'apply' : 'preview', profile, tool, runtime, steps, blockers, next };
    io.stdout((json ? JSON.stringify(report) : [
        '项目接入' + (apply ? '执行' : '预演') + '：' + (report.ok ? '通过' : '未通过'),
        ...steps.map(s => s.id + '：' + (s.ok ? JSON.stringify(s.result) : s.error)),
        '环境（未执行宿主或浏览器）：' + JSON.stringify(runtime), ...blockers, next
    ].join('\n')) + '\n');
    return report.ok ? ExitCode.Success : ExitCode.Failure;
}
