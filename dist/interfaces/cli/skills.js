import { parseArgs } from 'node:util';
import { projectSkill, folders, isSkillName } from '../../adapters/codex-project/skill.js';
import { ExitCode } from '../../shared/exit-codes.js';
export function runSkills(argv, io) {
    const usage = 'testops skills install|status|uninstall --tool codex|claude|kiro|qoder [--skill testops-web-sit|testops-project-explorer] --project <dir> [--json]（install 支持 --dry-run；uninstall 默认预览，--apply 才卸载）';
    const [mode, ...args] = argv;
    if (mode === '--help' || mode === '-h') {
        io.stdout(usage + '\n');
        return ExitCode.Success;
    }
    if (mode !== 'install' && mode !== 'status' && mode !== 'uninstall') {
        io.stderr(usage + '\n');
        return ExitCode.Usage;
    }
    let project, json, dryRun, apply, selected, tool;
    try {
        const { values, tokens } = parseArgs({ args, tokens: true, options: { tool: { type: 'string' }, skill: { type: 'string' }, project: { type: 'string' }, apply: { type: 'boolean' }, json: { type: 'boolean' }, 'dry-run': { type: 'boolean' }, help: { type: 'boolean', short: 'h' } } });
        if (values.help) {
            io.stdout(usage + '\n');
            return ExitCode.Success;
        }
        const names = tokens.filter(t => t.kind === 'option').map(t => t.name);
        if (new Set(names).size !== names.length || !values.tool || !Object.hasOwn(folders, values.tool) || !values.project?.trim() || (mode !== 'install' && values['dry-run']) || (mode !== 'uninstall' && values.apply))
            throw Error();
        const requested = values.skill ?? 'testops-web-sit';
        if (!isSkillName(requested))
            throw Error();
        selected = requested;
        tool = values.tool;
        apply = !!values.apply;
        project = values.project;
        json = !!values.json;
        dryRun = !!values['dry-run'];
    }
    catch {
        io.stderr(usage + '\n');
        return ExitCode.Usage;
    }
    try {
        const result = projectSkill(tool, project, mode, dryRun, apply, selected);
        io.stdout((json ? JSON.stringify(result) : result.path + '：' + result.state + '；本命令仅检查项目文件，不检查工具运行时。') + '\n');
        return result.ok ? ExitCode.Success : ExitCode.Failure;
    }
    catch (e) {
        const reason = e instanceof Error ? e.message : '操作失败';
        io.stderr(reason + '\n');
        if (json)
            io.stdout(JSON.stringify({ schemaVersion: 1, ok: false, error: reason }) + '\n');
        return ExitCode.Failure;
    }
}
