import { parseArgs } from 'node:util';
import { initialize, diagnose } from '../../adapters/local-bootstrap/project.js';
import { ExitCode } from '../../shared/exit-codes.js';
export function runBootstrap(command, args, io) {
    const usage = command === 'init' ? 'testops init <project-dir> [--dry-run] [--json]' : 'testops doctor [--project <dir>] [--profile core|web] [--json]';
    let project, profile, json, dryRun;
    try {
        const parsed = parseArgs({ args: [...args], allowPositionals: true, options: {
                json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' }, ...(command === 'init' ? { 'dry-run': { type: 'boolean' } } : { project: { type: 'string' }, profile: { type: 'string' } })
            } });
        const values = parsed.values;
        if (values.help) {
            io.stdout(usage + '\n');
            return ExitCode.Success;
        }
        if (parsed.positionals.length !== (command === 'init' ? 1 : 0))
            throw Error();
        json = values.json === true;
        dryRun = values['dry-run'] === true;
        project = command === 'init' ? parsed.positionals[0] : values.project;
        if (project !== undefined && !project.trim())
            throw Error();
        const selection = values.profile ?? 'core';
        if (selection !== 'core' && selection !== 'web')
            throw Error();
        profile = selection;
    }
    catch {
        io.stderr('用法：' + usage + '\n');
        return ExitCode.Usage;
    }
    try {
        const r = command === 'init' ? initialize(project, dryRun) : diagnose(project, profile);
        io.stdout((json ? JSON.stringify(r) : 'checks' in r ? r.checks.map(c => c.id + ' [' + c.status + '] ' + c.detail).join('\n') : (dryRun ? '计划创建：' : '已创建：') + (r.changes.join('、') || '无需更改')) + '\n');
        return r.ok ? ExitCode.Success : ExitCode.Failure;
    }
    catch (e) {
        const reason = e instanceof Error ? e.message : '操作失败';
        io.stderr(reason + '\n');
        if (json)
            io.stdout(JSON.stringify({ schemaVersion: 1, ok: false, error: reason }) + '\n');
        return ExitCode.Failure;
    }
}
