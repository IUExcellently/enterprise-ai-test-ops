import { constants, closeSync, fstatSync, lstatSync, mkdirSync, openSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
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
            mkdirSync(base, { mode: 0o700 });
        for (const [name, value] of files)
            if (planned.includes(name))
                writeFileSync(join(base, name), value, { flag: 'wx', mode: 0o600 });
        for (const name of ['assets', 'runs'])
            if (planned.includes(name))
                mkdirSync(join(base, name), { mode: 0o700 });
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
