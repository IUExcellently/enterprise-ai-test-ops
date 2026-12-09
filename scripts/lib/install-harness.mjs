// @ts-check
// 安装验证用的隔离环境工具：临时仓库、临时 npm 前缀与缓存、不可达的 registry、最小化 PATH。
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';

export const isWindows = process.platform === 'win32';
export const npmBin = isWindows ? 'npm.cmd' : 'npm';

/** 不可达的 registry 地址：任何对 npm registry 的访问都会失败，用来证明安装不需要 registry。 */
export const UNREACHABLE_REGISTRY = 'http://127.0.0.1:9/';

/**
 * @typedef {{ status: number | null, stdout: string, stderr: string }} RunResult
 */

/**
 * 运行命令并返回结果，不抛异常。
 * @param {string} cmd
 * @param {string[]} args
 * @param {{ cwd: string, env?: NodeJS.ProcessEnv, timeoutMs?: number }} opts
 * @returns {RunResult}
 */
export function run(cmd, args, opts) {
  const r = spawnSync(cmd, args, {
    cwd: opts.cwd,
    env: opts.env ?? process.env,
    encoding: 'utf8',
    timeout: opts.timeoutMs ?? 120_000,
    // Windows 上 .cmd 必须经由 shell 启动
    shell: isWindows && /\.cmd$/i.test(cmd),
    maxBuffer: 64 * 1024 * 1024,
  });
  return { status: r.status, stdout: r.stdout ?? '', stderr: `${r.stderr ?? ''}${r.error ? String(r.error) : ''}` };
}

/**
 * 在 PATH 中查找可执行文件，用于构造最小 PATH 与证明全局工具不可见。
 * @param {string} name
 * @param {string} pathValue
 */
export function whichIn(name, pathValue) {
  const exts = isWindows ? ['.cmd', '.exe', ''] : [''];
  for (const dir of pathValue.split(delimiter).filter(Boolean)) {
    for (const ext of exts) {
      const p = join(dir, name + ext);
      if (existsSync(p)) return p;
    }
  }
  return undefined;
}

/**
 * 构造隔离环境变量：最小化 PATH（只含 Node、Git 所在目录与系统目录），排除开发者全局安装的工具。
 * Windows 上系统工具分布较散，保留原 PATH，并在验证记录中注明。
 * @returns {{ env: NodeJS.ProcessEnv, minimalPath: boolean }}
 */
export function isolatedEnv() {
  const base = { ...process.env, npm_config_update_notifier: 'false', npm_config_fund: 'false', npm_config_audit: 'false' };
  if (isWindows) return { env: base, minimalPath: false };
  const git = whichIn('git', process.env['PATH'] ?? '');
  const dirs = [dirname(process.execPath), git ? dirname(git) : '', '/usr/bin', '/bin', '/usr/sbin', '/sbin'].filter(Boolean);
  return { env: { ...base, PATH: [...new Set(dirs)].join(delimiter) }, minimalPath: true };
}

/**
 * npm 安装参数：隔离前缀与缓存，registry 不可达且不重试。
 * 用命令行参数而不是环境变量传入，避免被 npm 子进程继承后产生副作用。
 * @param {string} prefix
 * @param {string} cache
 */
export function isolatedNpmArgs(prefix, cache) {
  return ['--prefix', prefix, '--cache', cache, '--registry', UNREACHABLE_REGISTRY, '--fetch-retries', '0', '--fetch-timeout', '5000', '--no-audit', '--no-fund'];
}

/** 全局安装目录与命令目录在不同平台上的位置。 */
/** @param {string} prefix */
export function globalLayout(prefix) {
  return isWindows
    ? { modules: join(prefix, 'node_modules'), bin: prefix, cmd: join(prefix, 'testops.cmd') }
    : { modules: join(prefix, 'lib', 'node_modules'), bin: join(prefix, 'bin'), cmd: join(prefix, 'bin', 'testops') };
}

/**
 * 把源仓库中应被跟踪的文件（遵守 .gitignore）复制到 dest，并初始化为一个有一次提交的 Git 仓库。
 * 这样既不需要在用户真实仓库中提交，也能得到可用于"指定 Commit 安装"的 SHA。
 * @param {string} srcRoot
 * @param {string} dest
 * @param {NodeJS.ProcessEnv} env
 */
export function createSnapshotRepo(srcRoot, dest, env) {
  const ls = run('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { cwd: srcRoot, env });
  if (ls.status !== 0) throw new Error(`git ls-files 失败：${ls.stderr}`);
  const files = ls.stdout.split('\0').filter((f) => f && existsSync(join(srcRoot, f)));
  for (const f of files) {
    mkdirSync(dirname(join(dest, f)), { recursive: true });
    cpSync(join(srcRoot, f), join(dest, f));
  }
  const git = (/** @type {string[]} */ args) => {
    const r = run('git', ['-c', 'user.name=aitestops-verify', '-c', 'user.email=verify@localhost', '-c', 'commit.gpgsign=false', '-c', 'core.autocrlf=false', ...args], { cwd: dest, env });
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} 失败：${r.stderr}`);
    return r.stdout.trim();
  };
  git(['init', '-q']);
  git(['add', '-A']);
  git(['commit', '-q', '-m', 'verify-install snapshot']);
  return { fileCount: files.length, sha: git(['rev-parse', 'HEAD']) };
}

/**
 * 在 npm 缓存索引中查找某些包名的记录，用于证明安装过程没有下载这些包。
 * @param {string} cacheDir
 * @param {string[]} names
 */
export function findCachedPackages(cacheDir, names) {
  const index = join(cacheDir, '_cacache', 'index-v5');
  if (!existsSync(index)) return [];
  /** @type {Set<string>} */
  const hits = new Set();
  /** @param {string} d */
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const text = readFileSync(p, 'utf8');
        for (const n of names) if (text.includes(`/${n}/-/`) || text.includes(`/${n}"`)) hits.add(n);
      }
    }
  };
  walk(index);
  return [...hits].sort();
}

/**
 * 比较两个"路径 -> 哈希"快照，返回有差异的路径。
 * @param {Map<string, string>} before
 * @param {Map<string, string>} after
 */
export function diffSnapshots(before, after) {
  const keys = new Set([...before.keys(), ...after.keys()]);
  return [...keys].filter((k) => before.get(k) !== after.get(k)).sort();
}
/** 预置运行时依赖缓存时使用的公网 registry。这是安装验证中唯一允许的网络访问，只读取公开包。 */
export const PUBLIC_REGISTRY = 'https://registry.npmjs.org/';
/**
 * 从 package-lock.json 读出运行时依赖闭包（非 dev 的包），按包名排序。
 * @param {unknown} lock package-lock.json 内容
 * @returns {{ name: string, version: string }[]}
 */
export function runtimeClosure(lock) {
  const packages = /** @type {Record<string, { version?: string, dev?: boolean }>} */ (
    (lock && typeof lock === 'object' && 'packages' in lock ? lock.packages : undefined) ?? {}
  );
  /** @type {Map<string, { name: string, version: string }>} */
  const out = new Map();
  for (const [key, info] of Object.entries(packages)) {
    if (key === '' || info.dev === true || !info.version) continue;
    const name = key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length);
    out.set(`${name}@${info.version}`, { name, version: info.version });
  }
  return [...out.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}
/**
 * 列出安装目录 node_modules 中实际安装的包（含嵌套与带作用域的包），返回 name@version，按字典序排序。
 * @param {string} modulesDir
 * @returns {string[]}
 */
export function installedPackages(modulesDir) {
  /** @type {string[]} */
  const out = [];
  /** @param {string} dir */
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      if (name.startsWith('.')) continue;
      if (name.startsWith('@')) {
        for (const sub of readdirSync(join(dir, name))) visit(join(dir, name, sub), `${name}/${sub}`);
      } else visit(join(dir, name), name);
    }
  };
  /** @param {string} pkgDir @param {string} name */
  const visit = (pkgDir, name) => {
    const manifest = join(pkgDir, 'package.json');
    if (existsSync(manifest)) {
      /** @type {unknown} */
      const raw = JSON.parse(readFileSync(manifest, 'utf8'));
      out.push(`${name}@${String(/** @type {{ version?: unknown }} */ (raw).version)}`);
    }
    walk(join(pkgDir, 'node_modules'));
  };
  walk(modulesDir);
  return out.sort();
}
/**
 * 离线安装参数：隔离前缀与缓存，强制离线（npm 保证不发出网络请求），registry 与预置缓存时一致以便命中缓存键。
 * @param {string} prefix
 * @param {string} cache
 */
export function offlineNpmArgs(prefix, cache) {
  return ['--prefix', prefix, '--cache', cache, '--offline', '--registry', PUBLIC_REGISTRY, '--no-audit', '--no-fund'];
}
