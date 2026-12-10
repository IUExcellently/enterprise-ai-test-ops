import { execFileSync } from 'node:child_process';
import { constants, closeSync, fstatSync, lstatSync, mkdirSync, mkdtempSync, openSync, readFileSync, realpathSync, renameSync, rmSync, rmdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';
const marker = '{"schemaVersion":1,"kind":"TestOpsProject","assets":"assets","runs":"runs"}\n';
const guide = '# 独立测试区\n将经校验的需求、验收标准、用例和门禁策略放入 assets/。草稿不要标为已审批。\n执行 testops validate <project-dir>/.testops/assets；通过后参见 testops run --help。runs/ 用于保存各次运行。初始化不会生成审批、配置浏览器或执行测试。\n';
const files = [['project.json', marker], ['README.md', guide]];
function stat(p) { return lstatSync(p, { throwIfNoEntry: false }); }
function projectRoot(p) {
    const root = resolve(p);
    if (!stat(root)?.isDirectory() || realpathSync(root) !== root)
        throw Error('项目必须为已存在的真实目录；请使用无符号链接的规范路径。');
    return root;
}
function matches(path, value) {
    if (!stat(path)?.isFile())
        return false;
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
        const s = fstatSync(fd);
        return s.isFile() && s.size === Buffer.byteLength(value) && readFileSync(fd, 'utf8') === value;
    }
    finally {
        closeSync(fd);
    }
}
/** 在同一卷备齐内容，再发布到正式目录。遗留的来源不明空目录不能接管。 */
function publishNew(base) {
    const stage = mkdtempSync(join(dirname(base), '.testops-init-'));
    let moved = false;
    try {
        for (const [name, value] of files) {
            writeFileSync(join(stage, name), value, { flag: 'wx', mode: 0o600 });
        }
        for (const name of ['assets', 'runs'])
            mkdirSync(join(stage, name), { mode: 0o700 });
        if (process.platform === 'win32') {
            // 与草案发布相同：Directory.Move 不替换既有目录；固定命令不解释项目路径。
            const systemRoot = process.env['SystemRoot'];
            if (!systemRoot || !isAbsolute(systemRoot))
                throw Error('系统目录不可用，未发布测试区。');
            const command = 'try { [IO.Directory]::Move($env:TESTOPS_INIT_FROM,$env:TESTOPS_INIT_TO); exit 0 } catch { exit 1 }';
            execFileSync(join(systemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoLogo', '-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(command, 'utf16le').toString('base64')], { shell: false, windowsHide: true, timeout: 15_000, stdio: 'ignore',
                env: { SystemRoot: systemRoot, WINDIR: systemRoot, TESTOPS_INIT_FROM: stage, TESTOPS_INIT_TO: base } });
        }
        else {
            // POSIX 的 rename 可替换空目录。只允许替换本次独占预留，不碰预先存在的空目录。
            mkdirSync(base, { mode: 0o700 });
            const reserved = lstatSync(base, { bigint: true });
            try {
                renameSync(stage, base);
            }
            catch (error) {
                const current = lstatSync(base, { bigint: true, throwIfNoEntry: false });
                if (current?.isDirectory() && current.dev === reserved.dev && current.ino === reserved.ino) {
                    // 只移除空预留。其他进程若写入内容，保留现场，避免误删。
                    try {
                        rmdirSync(base);
                    }
                    catch { /* 保留目录，原始发布错误继续上报。 */ }
                }
                throw error;
            }
        }
        moved = true;
    }
    finally {
        if (!moved)
            rmSync(stage, { recursive: true, force: true });
    }
}
export function initialize(project, dryRun) {
    const base = join(projectRoot(project), '.testops');
    const state = stat(base);
    if (state && (!state.isDirectory() || !matches(join(base, 'project.json'), marker)))
        throw Error('.testops 已存在但不是本工具创建的目录；不会覆盖。');
    const planned = [];
    if (!state)
        planned.push('.testops');
    for (const [name, value] of files) {
        const path = join(base, name);
        if (!stat(path))
            planned.push(name);
        else if (!matches(path, value))
            throw Error('已有文件冲突：' + name + '；不会覆盖。');
    }
    for (const name of ['assets', 'runs']) {
        const s = stat(join(base, name));
        if (!s)
            planned.push(name);
        else if (!s.isDirectory())
            throw Error('目录冲突：' + name + '；不会覆盖。');
    }
    if (!dryRun) {
        if (!state)
            publishNew(base);
        else {
            for (const [name, value] of files)
                if (planned.includes(name))
                    writeFileSync(join(base, name), value, { flag: 'wx', mode: 0o600 });
            for (const name of ['assets', 'runs'])
                if (planned.includes(name))
                    mkdirSync(join(base, name), { mode: 0o700 });
        }
    }
    return { schemaVersion: 1, ok: true, dryRun, changes: planned.map(n => n === '.testops' ? n : '.testops/' + n) };
}
export function diagnose(project, profile) {
    const checks = [{ id: 'runtime', status: 'ready', detail: process.version + ' ' + process.platform + '/' + process.arch }];
    const root = project === undefined && profile === 'core' ? undefined : projectRoot(project ?? '.');
    if (root) {
        const base = join(root, '.testops');
        const valid = stat(base)?.isDirectory() && matches(join(base, 'project.json'), marker) && ['assets', 'runs'].every(n => stat(join(base, n))?.isDirectory());
        checks.push({ id: 'project', status: valid ? 'ready' : stat(base) ? 'unknown' : 'missing', detail: valid ? '测试区已初始化' : '请检查测试区或运行 testops init。' });
        if (profile === 'web') {
            const p = join(root, 'node_modules', '@playwright', 'test', 'package.json');
            const present = stat(p)?.isFile();
            checks.push({ id: 'playwright-manifest', status: present ? 'ready' : 'missing', detail: present ? '项目本地存在包清单；未加载项目代码。' : '未找到项目本地 @playwright/test 清单。' });
            checks.push({ id: 'browser-launch', status: 'unknown', detail: '未启动浏览器；请在获准的非生产环境执行测试核验。' });
        }
    }
    return { schemaVersion: 1, profile, ok: checks.every(c => c.status === 'ready'), checks };
}
