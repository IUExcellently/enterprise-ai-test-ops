import { createHash, randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { copyFileSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, readlinkSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, parse, relative, resolve, sep, delimiter, win32 } from 'node:path';
const matchHex = /^[0-9a-f]{64}$/;
const matchId = /^rev-[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hash = (data) => createHash('sha256').update(data).digest('hex');
const stat = (p) => lstatSync(p, { throwIfNoEntry: false });
function canonical(p, type) {
    const path = resolve(p);
    const s = stat(path);
    if (!(type === 'dir' ? s?.isDirectory() : s?.isFile()) || realpathSync(path) !== path)
        throw Error('需要无符号链接的既存规范路径：' + path);
    return path;
}
function inside(root, p) { const rel = relative(root, p); return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep); }
function object(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
function revision(v) { return object(v) && typeof v.id === 'string' && matchId.test(v.id) && typeof v.artifact === 'string' && matchHex.test(v.artifact) && typeof v.tree === 'string' && matchHex.test(v.tree) && typeof v.version === 'string' && /^[0-9A-Za-z.+-]{1,128}$/.test(v.version); }
function readState(path, prefix) {
    canonical(path, 'file');
    const v = JSON.parse(readFileSync(path, 'utf8'));
    if (!object(v) || v.format !== 1 || v.prefix !== prefix || !(v.active === null || revision(v.active)) || !(v.previous === null || revision(v.previous)) || (v.active && v.previous && v.active.id === v.previous.id))
        throw Error('管理记录异常；拒绝修改。');
    return { format: 1, prefix, active: v.active, previous: v.previous };
}
function fingerprint(root) {
    canonical(root, 'dir');
    const h = createHash('sha256');
    function walk(dir) {
        for (const name of readdirSync(dir).sort()) {
            const path = join(dir, name), s = lstatSync(path), key = relative(root, path);
            if (s.isDirectory()) {
                h.update(JSON.stringify(['d', key, s.mode & 0o777]));
                walk(path);
            }
            else if (s.isFile()) {
                h.update(JSON.stringify(['f', key, s.mode & 0o777, hash(readFileSync(path))]));
            }
            else if (s.isSymbolicLink()) {
                const dst = readlinkSync(path);
                if (isAbsolute(dst) || !inside(root, resolve(dir, dst)))
                    throw Error('版本的链接越界。');
                h.update(JSON.stringify(['l', key, dst]));
            }
            else
                throw Error('不支持此类文件。');
        }
    }
    walk(root);
    return h.digest('hex');
}
function healthy(base, r) { try {
    return fingerprint(join(base, r.id)) === r.tree;
}
catch {
    return false;
} }
function atomicState(file, state) { const temp = join(dirname(file), 'state-' + randomUUID() + '.tmp'); writeFileSync(temp, JSON.stringify(state), { flag: 'wx', mode: 0o600 }); renameSync(temp, file); }
function copyCache(src, dst) {
    mkdirSync(dst, { mode: 0o700 });
    for (const name of readdirSync(src)) {
        const a = join(src, name), b = join(dst, name), s = lstatSync(a);
        if (s.isDirectory())
            copyCache(a, b);
        else if (s.isFile())
            copyFileSync(a, b);
        else
            throw Error('缓存含非普通文件。');
    }
}
/** Windows 不经过 npm.cmd 或 shell；仅支持官方 Node 目录旁附带的 npm。 */
export function windowsLifecycleTools(node, systemRoot) {
    if (!win32.isAbsolute(node) || win32.basename(node).toLowerCase() !== 'node.exe' || !/^[A-Za-z]:[\\\\/]/.test(systemRoot) || win32.normalize(systemRoot) !== systemRoot)
        throw Error('Windows 系统路径无效。');
    return { node, npmCli: win32.join(win32.dirname(node), 'node_modules', 'npm', 'bin', 'npm-cli.js'), tar: win32.join(systemRoot, 'System32', 'tar.exe') };
}
function stage(base, artifact, digest, cache) {
    const scratch = mkdtempSync(join(realpathSync(tmpdir()), 'testops-stage-'));
    const candidate = mkdtempSync(join(base, 'stage-'));
    try {
        const archive = join(scratch, 'release.tgz'), privateCache = join(scratch, 'cache'), home = join(scratch, 'home');
        writeFileSync(archive, artifact, { flag: 'wx' });
        mkdirSync(home);
        mkdirSync(privateCache);
        // 仅从已验证散列的本地包读取元数据；不把 tar 成员解压到工作区。
        const win = process.platform === 'win32';
        const osRoot = process.env.SystemRoot ?? process.env.SYSTEMROOT ?? '';
        const wt = win ? windowsLifecycleTools(process.execPath, osRoot) : undefined;
        const tar = wt ? canonical(wt.tar, 'file') : 'tar';
        const npm = wt ? canonical(wt.node, 'file') : 'npm';
        const npmArgs = wt ? [canonical(wt.npmCli, 'file')] : [];
        const isolated = { PATH: wt ? [dirname(wt.node), dirname(wt.tar)].join(delimiter) : process.env.PATH, HOME: home, TMPDIR: scratch, ...(wt ? { SystemRoot: osRoot, windir: osRoot, TEMP: scratch, TMP: scratch, USERPROFILE: home, APPDATA: join(home, 'AppData', 'Roaming'), LOCALAPPDATA: join(home, 'AppData', 'Local') } : {}) };
        const manifest = spawnSync(tar, ['-xOf', archive, 'package/package.json'], { encoding: 'utf8', cwd: scratch, env: isolated, timeout: 10000, maxBuffer: 1024 * 1024 });
        if (manifest.status !== 0)
            throw Error('本地制品清单无法读取。');
        const m = JSON.parse(manifest.stdout);
        if (!object(m) || m.name !== 'ai-testops' || typeof m.version !== 'string' || !/^[0-9A-Za-z.+-]{1,128}$/.test(m.version) || !object(m.bin) || m.bin.testops !== 'bin/testops.js' || !object(m.dependencies) || Object.values(m.dependencies).some(v => typeof v !== 'string' || !/^\d+\.\d+\.\d+$/.test(v)) || ['optionalDependencies', 'peerDependencies', 'bundledDependencies', 'bundleDependencies', 'workspaces', 'overrides'].some(k => k in m))
            throw Error('仅支持依赖固定为 registry 版本的 ai-testops 本地发行包。');
        copyCache(canonical(join(cache, '_cacache'), 'dir'), join(privateCache, '_cacache'));
        writeFileSync(join(candidate, 'package.json'), '{"name":"testops-managed-prefix","private":true}\n', { flag: 'wx' });
        const r = spawnSync(npm, [...npmArgs, 'install', archive, '--prefix', candidate, '--cache', privateCache, '--offline', '--ignore-scripts', '--omit=dev', '--no-audit', '--no-fund', '--no-package-lock', '--no-save', '--registry=https://registry.npmjs.org/', '--git=/nonexistent/testops-disabled-git'], { cwd: candidate, env: { ...isolated, npm_config_userconfig: join(scratch, 'empty-user'), npm_config_globalconfig: join(scratch, 'empty-global'), npm_config_update_notifier: 'false' }, encoding: 'utf8', timeout: 90000 });
        if (r.status !== 0)
            throw Error('离线安装失败；检查 npm、制品及完整的依赖缓存。');
        canonical(join(candidate, 'node_modules', 'ai-testops', 'bin', 'testops.js'), 'file');
        const tree = fingerprint(candidate), id = 'rev-' + randomUUID();
        renameSync(candidate, join(base, id));
        return { id, artifact: digest, version: m.version, tree };
    }
    finally {
        rmSync(scratch, { recursive: true, force: true });
        rmSync(candidate, { recursive: true, force: true });
    }
}
export function checkLifecyclePlatform(platform) {
    if (platform !== 'darwin' && platform !== 'linux' && platform !== 'win32')
        throw Error('当前平台不支持专用前缀生命周期。');
}
export function lifecycle(op, o) {
    checkLifecyclePlatform(process.platform);
    const prefix = canonical(o.prefix, 'dir');
    if (prefix === parse(prefix).root || prefix === realpathSync(homedir()))
        throw Error('拒绝使用根目录或用户主目录。');
    const base = join(prefix, '.testops-runtime'), file = join(base, 'state.json');
    let state = { format: 1, prefix, active: null, previous: null };
    const exists = !!stat(base);
    if (exists) {
        canonical(base, 'dir');
        state = readState(file, prefix);
    }
    const describe = (s, action, retained = []) => ({ schemaVersion: 1, operation: op, action, ok: s.active ? healthy(base, s.active) : true, active: s.active, previous: s.previous, entry: s.active ? join(base, s.active.id, 'node_modules', 'ai-testops', 'bin', 'testops.js') : null, retained });
    if (!exists && op === 'install' && readdirSync(prefix).length)
        throw Error('首次安装需要专用空目录，不接管现有目录。');
    if (op === 'status')
        return describe(state, 'status');
    let artifact, cache;
    if (o.artifact && o.sha256 && o.cache) {
        const src = canonical(o.artifact, 'file');
        if (lstatSync(src).size > 64 * 1024 * 1024)
            throw Error('本地制品超出大小限制。');
        artifact = readFileSync(src);
        if (!matchHex.test(o.sha256) || hash(artifact) !== o.sha256)
            throw Error('制品 SHA-256 不匹配。');
        cache = canonical(o.cache, 'dir');
        canonical(join(cache, '_cacache'), 'dir');
    }
    const needsRelease = op === 'install' || op === 'update' || op === 'repair';
    if (needsRelease && (!artifact || !cache || !o.sha256))
        throw Error('需要制品、SHA-256 和显式离线缓存。');
    if (op === 'install' && state.active && state.active.artifact !== o.sha256)
        throw Error('已有活动版本；请使用 update。');
    if (op === 'repair' && state.active?.artifact !== o.sha256)
        throw Error('修复需要活动版本的原始制品与散列。');
    if ((op === 'update' || op === 'repair') && !state.active)
        throw Error('无活动版本。');
    if (op === 'rollback' && (!state.previous || !healthy(base, state.previous)))
        throw Error('无完整可回滚版本。');
    if (needsRelease && state.active?.artifact === o.sha256 && state.active && healthy(base, state.active))
        return describe(state, 'unchanged');
    if (op === 'uninstall' && !state.active && !state.previous)
        return describe(state, 'absent');
    if (!o.apply)
        return { ...describe(state, 'planned'), ok: true };
    if (!exists) {
        mkdirSync(base, { mode: 0o700 });
        writeFileSync(file, JSON.stringify(state), { flag: 'wx', mode: 0o600 });
    }
    const lock = join(base, 'operation.lock');
    mkdirSync(lock, { mode: 0o700 });
    try {
        if (JSON.stringify(readState(file, prefix)) !== JSON.stringify(state))
            throw Error('版本状态已变化，请重试。');
        const retained = [];
        if (op === 'uninstall') {
            const old = state;
            state = { ...state, active: null, previous: null };
            atomicState(file, state);
            for (const r of [old.active, old.previous])
                if (r) {
                    if (healthy(base, r))
                        rmSync(join(base, r.id), { recursive: true });
                    else
                        retained.push(r.id);
                }
        }
        else if (op === 'rollback') {
            if (!state.previous || !healthy(base, state.previous))
                throw Error('回滚版本已变化。');
            state = { ...state, active: state.previous, previous: state.active };
            atomicState(file, state);
        }
        else {
            if (!artifact || !cache || !o.sha256)
                throw Error('缺少制品。');
            const old = state;
            const next = stage(base, artifact, o.sha256, cache);
            const previous = op === 'repair' ? old.previous : old.active;
            state = { ...state, active: next, previous };
            atomicState(file, state);
            const unused = op === 'repair' ? old.active : old.previous;
            if (unused) {
                if (healthy(base, unused))
                    rmSync(join(base, unused.id), { recursive: true });
                else
                    retained.push(unused.id);
            }
        }
        return describe(state, 'applied', retained);
    }
    finally {
        rmdirSync(lock);
    }
}
