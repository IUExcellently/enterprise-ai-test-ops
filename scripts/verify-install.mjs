#!/usr/bin/env node
// @ts-check
// npm run verify:install：在隔离环境中真实执行各种安装方式，验证预构建产物无需编译、无需开发依赖即可安装运行。
// 用法：node scripts/verify-install.mjs [--report <证据 JSON 输出路径>]
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { repoRoot } from './lib/build.mjs';
import { hashTree } from './lib/dist-check.mjs';
import {
  createSnapshotRepo,
  diffSnapshots,
  findCachedPackages,
  globalLayout,
  isolatedEnv,
  isolatedNpmArgs,
  npmBin,
  run,
  whichIn,
} from './lib/install-harness.mjs';

/** 安装目录中不应出现的内容。 */
const FORBIDDEN_IN_INSTALL = [/^openspec\//, /^examples\//, /^scripts\//, /^src\//, /^docs\//, /\.test\.[cm]?[jt]s$/, /__fixtures__/, /\.ts$/, /\.map$/];
/** 安装目录中必须存在的内容。 */
const REQUIRED_IN_INSTALL = ['bin/testops.js', 'bin/node-version.js', 'dist/interfaces/cli/main.js', 'LICENSE', 'README.md', 'package.json'];

const reportArg = process.argv.indexOf('--report');
const reportPath = reportArg !== -1 ? resolve(process.argv[reportArg + 1] ?? '') : undefined;

/** @type {{ readonly name: string, ok: boolean, details: string[] }[]} */
const scenarios = [];
/** @param {string} m */
const log = (m) => process.stdout.write(`${m}\n`);

/**
 * 执行一个场景，失败不影响后续场景，最后汇总。
 * @param {string} name
 * @param {(details: string[]) => void} fn  通过 throw 表示失败
 */
function scenario(name, fn) {
  /** @type {string[]} */
  const details = [];
  try {
    fn(details);
    scenarios.push({ name, ok: true, details });
    log(`[通过] ${name}`);
  } catch (error) {
    details.push(`失败原因：${error instanceof Error ? error.message : String(error)}`);
    scenarios.push({ name, ok: false, details });
    log(`[失败] ${name}`);
  }
  for (const d of details) log(`       ${d}`);
}

/**
 * @param {unknown} cond
 * @param {string} msg
 * @returns {asserts cond}
 */
function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

/** @param {string} file */
const sha256 = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

/**
 * 运行安装后的命令，做核心功能冒烟：版本、帮助、未知命令的退出码。
 * @param {string} prefix
 * @param {NodeJS.ProcessEnv} env
 * @param {string} cwd
 * @param {string} expectedVersion
 * @param {string[]} details
 */
function smokeCli(prefix, env, cwd, expectedVersion, details) {
  const { cmd } = globalLayout(prefix);
  assert(existsSync(cmd), `安装后未找到命令：${cmd}`);
  const v = run(cmd, ['--version'], { cwd, env });
  assert(v.status === 0 && v.stdout.trim() === expectedVersion, `testops --version 输出 "${v.stdout.trim()}"（退出码 ${String(v.status)}），预期 "${expectedVersion}"`);
  const h = run(cmd, ['--help'], { cwd, env });
  assert(h.status === 0 && h.stdout.includes('用法'), `testops --help 异常（退出码 ${String(h.status)}）`);
  const u = run(cmd, ['no-such-command'], { cwd, env });
  assert(u.status === 2, `未知命令的退出码为 ${String(u.status)}，预期 2`);
  details.push(`testops --version=${expectedVersion}，--help 退出码 0，未知命令退出码 2`);
}

/**
 * 检查安装目录的内容：必需文件齐全、不含开发文件、没有安装任何依赖。
 * @param {string} prefix
 * @param {string} pkgName
 * @param {string[]} details
 */
function checkInstalledFiles(prefix, pkgName, details) {
  const dir = join(globalLayout(prefix).modules, pkgName);
  const files = [...hashTree(dir).keys()];
  const missing = REQUIRED_IN_INSTALL.filter((f) => !files.includes(f));
  const forbidden = files.filter((f) => FORBIDDEN_IN_INSTALL.some((re) => re.test(f)));
  assert(missing.length === 0, `安装目录缺少：${missing.join('、')}`);
  assert(forbidden.length === 0, `安装目录包含不应分发的文件：${forbidden.join('、')}`);
  assert(!existsSync(join(dir, 'node_modules')), '安装目录中出现了 node_modules，说明安装了依赖');
  details.push(`安装目录 ${files.length} 个文件，必需文件齐全，无源码/测试/OpenSpec/示例/source map，无 node_modules`);
}

function main() {
  /** @type {unknown} */
  const rawPkg = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'));
  const pkg = /** @type {{ name: string, version: string, devDependencies: Record<string, string> }} */ (rawPkg);
  const devDeps = [...Object.keys(pkg.devDependencies), 'vite', 'rolldown'];
  const { env, minimalPath } = isolatedEnv();
  const tmp = mkdtempSync(join(tmpdir(), 'aitestops-install-'));
  const userNpmrc = join(homedir(), '.npmrc');
  /** @param {string} p */
  const fileHash = (p) => (existsSync(p) ? sha256(p) : '<不存在>');

  // 验证前快照：真实全局前缀、用户级 npm 配置
  const realPrefix = run(npmBin, ['prefix', '-g'], { cwd: tmp }).stdout.trim();
  const realLayout = globalLayout(realPrefix);
  const snapshotGlobal = () =>
    JSON.stringify([realLayout.modules, realLayout.bin].map((d) => (existsSync(d) ? readdirSync(d).sort() : [])));
  const globalBefore = snapshotGlobal();
  const npmrcBefore = fileHash(userNpmrc);

  let i = 0;
  const fresh = () => {
    i += 1;
    return { prefix: join(tmp, `prefix-${i}`), cache: join(tmp, `cache-${i}`) };
  };

  try {
    // 模拟的业务项目：所有安装命令都在这里执行，验证安装不修改它
    const biz = join(tmp, 'business-project');
    mkdirSync(join(biz, 'src'), { recursive: true });
    writeFileSync(join(biz, 'package.json'), '{\n  "name": "demo-business-app",\n  "private": true\n}\n');
    writeFileSync(join(biz, '.npmrc'), 'save-exact=true\n');
    writeFileSync(join(biz, 'src', 'index.js'), 'console.log("business");\n');
    const bizBefore = hashTree(biz);

    const repo = join(tmp, 'repo');
    const snap = createSnapshotRepo(repoRoot, repo, env);
    const gitUrl = `git+${pathToFileURL(repo).href}`;
    log(`隔离环境：临时目录 ${tmp}`);
    log(`  快照仓库 ${snap.fileCount} 个文件，提交 ${snap.sha}`);
    log(`  registry 指向不可达地址；PATH ${minimalPath ? '已最小化' : '未最小化（Windows）'}；全局 tsc ${whichIn('tsc', env['PATH'] ?? '') ? '可见' : '不可见'}`);
    log(`  快照仓库中 node_modules ${existsSync(join(repo, 'node_modules')) ? '存在' : '不存在'}`);

    scenario('Git 安装（无需编译、无需开发依赖、不访问 registry）', (d) => {
      const { prefix, cache } = fresh();
      const r = run(npmBin, ['install', '-g', ...isolatedNpmArgs(prefix, cache), gitUrl], { cwd: biz, env });
      assert(r.status === 0, `npm install 退出码 ${String(r.status)}：${r.stderr.slice(0, 2000)}`);
      const cached = findCachedPackages(cache, devDeps);
      assert(cached.length === 0, `临时缓存中出现了开发依赖：${cached.join('、')}`);
      d.push('临时缓存中没有任何开发依赖的下载记录');
      checkInstalledFiles(prefix, pkg.name, d);
      smokeCli(prefix, env, biz, pkg.version, d);
    });

    scenario('指定 Commit 安装', (d) => {
      // 克隆快照仓库并追加一个只修改版本号的提交：HEAD 的版本变为探针版本。
      // 用旧 Commit 安装得到原版本、用 HEAD 安装得到探针版本，才能证明安装确实固定在指定 Commit 上。
      const repo2 = join(tmp, 'repo-two-commits');
      const probeVersion = `${pkg.version}-commit-probe`;
      const gitIn = (/** @type {string} */ cwd, /** @type {string[]} */ args) => {
        const r = run('git', ['-c', 'user.name=aitestops-verify', '-c', 'user.email=verify@localhost', '-c', 'commit.gpgsign=false', ...args], { cwd, env });
        assert(r.status === 0, `git ${args.join(' ')} 失败：${r.stderr}`);
      };
      gitIn(tmp, ['clone', '-q', repo, repo2]);
      const manifestPath = join(repo2, 'package.json');
      writeFileSync(manifestPath, readFileSync(manifestPath, 'utf8').replace(`"version": "${pkg.version}"`, `"version": "${probeVersion}"`));
      gitIn(repo2, ['commit', '-q', '-am', 'probe: bump version']);
      const url2 = `git+${pathToFileURL(repo2).href}`;

      const pinned = fresh();
      const r1 = run(npmBin, ['install', '-g', ...isolatedNpmArgs(pinned.prefix, pinned.cache), `${url2}#${snap.sha}`], { cwd: biz, env });
      assert(r1.status === 0, `按 Commit 安装退出码 ${String(r1.status)}：${r1.stderr.slice(0, 2000)}`);
      smokeCli(pinned.prefix, env, biz, pkg.version, d);
      d.push(`按 Commit ${snap.sha.slice(0, 12)} 安装得到版本 ${pkg.version}`);

      const head = fresh();
      const r2 = run(npmBin, ['install', '-g', ...isolatedNpmArgs(head.prefix, head.cache), url2], { cwd: biz, env });
      assert(r2.status === 0, `按 HEAD 安装退出码 ${String(r2.status)}：${r2.stderr.slice(0, 2000)}`);
      const v = run(globalLayout(head.prefix).cmd, ['--version'], { cwd: biz, env }).stdout.trim();
      assert(v === probeVersion, `按 HEAD 安装得到版本 "${v}"，预期 "${probeVersion}"`);
      d.push(`对照：按 HEAD 安装得到版本 ${probeVersion}`);
    });

    /** @type {string | undefined} */
    let tarball;
    scenario('npm pack 生成 tarball 并检查清单', (d) => {
      const packDir = join(tmp, 'pack');
      mkdirSync(packDir);
      // 在没有 node_modules 的快照仓库中打包，证明打包不依赖开发者本地依赖
      const r = run(npmBin, ['pack', '--json', '--ignore-scripts', '--pack-destination', packDir, '--cache', join(tmp, 'cache-pack')], { cwd: repo, env });
      assert(r.status === 0, `npm pack 退出码 ${String(r.status)}：${r.stderr.slice(0, 2000)}`);
      /** @type {unknown} */
      const rawPack = JSON.parse(r.stdout);
      const info = /** @type {{ filename: string, files: { path: string }[], integrity: string }[]} */ (rawPack)[0];
      assert(info !== undefined, 'npm pack 没有输出包信息');
      const paths = info.files.map((f) => f.path);
      const forbidden = paths.filter((p) => FORBIDDEN_IN_INSTALL.some((re) => re.test(p)));
      const missing = REQUIRED_IN_INSTALL.filter((f) => !paths.includes(f));
      assert(forbidden.length === 0, `tarball 包含不应发布的文件：${forbidden.join('、')}`);
      assert(missing.length === 0, `tarball 缺少：${missing.join('、')}`);
      tarball = join(packDir, info.filename);
      d.push(`tarball ${info.filename}，${paths.length} 个文件：${paths.join(', ')}`);
      d.push(`SHA-256 ${sha256(tarball)}`);
      d.push(`npm integrity ${info.integrity}`);
    });

    scenario('本地 tarball 安装（不访问 registry）', (d) => {
      const tb = tarball;
      assert(tb !== undefined, '前一场景未生成 tarball');
      const { prefix, cache } = fresh();
      const r = run(npmBin, ['install', '-g', ...isolatedNpmArgs(prefix, cache), tb], { cwd: biz, env });
      assert(r.status === 0, `npm install 退出码 ${String(r.status)}：${r.stderr.slice(0, 2000)}`);
      checkInstalledFiles(prefix, pkg.name, d);
      smokeCli(prefix, env, biz, pkg.version, d);
    });

    scenario('重复安装（幂等）', (d) => {
      const { prefix, cache } = fresh();
      for (const round of [1, 2]) {
        const r = run(npmBin, ['install', '-g', ...isolatedNpmArgs(prefix, cache), gitUrl], { cwd: biz, env });
        assert(r.status === 0, `第 ${round} 次安装退出码 ${String(r.status)}：${r.stderr.slice(0, 2000)}`);
      }
      const entries = readdirSync(globalLayout(prefix).modules).filter((e) => !e.startsWith('.'));
      assert(entries.length === 1 && entries[0] === pkg.name, `前缀中的包为 ${entries.join('、')}，预期只有 ${pkg.name}`);
      d.push('连续安装两次均成功，前缀中只有一份产品包');
      smokeCli(prefix, env, biz, pkg.version, d);
    });

    /**
     * @param {string} target
     * @param {string[]} d
     */
    const expectFailedInstall = (target, d) => {
      const { prefix, cache } = fresh();
      const r = run(npmBin, ['install', '-g', ...isolatedNpmArgs(prefix, cache), target], { cwd: biz, env, timeoutMs: 60_000 });
      assert(r.status !== 0 && r.status !== null, `预期安装失败，实际退出码 ${String(r.status)}`);
      const { modules, cmd } = globalLayout(prefix);
      assert(!existsSync(join(modules, pkg.name)), '失败后前缀中残留了产品包目录');
      assert(!existsSync(cmd), '失败后前缀中残留了 testops 命令');
      d.push(`安装以退出码 ${String(r.status)} 失败，前缀中无残留`);
    };

    scenario('安装失败：不存在的 Git 地址', (d) => {
      expectFailedInstall(`git+${pathToFileURL(join(tmp, 'no-such-repo')).href}`, d);
    });

    scenario('安装失败：损坏的 tarball', (d) => {
      const tb = tarball;
      assert(tb !== undefined, '前一场景未生成 tarball');
      const broken = join(tmp, 'broken.tgz');
      writeFileSync(broken, readFileSync(tb).subarray(0, 64));
      expectFailedInstall(broken, d);
    });

    scenario('对业务目录与用户 npm 配置无侵入', (d) => {
      const changed = diffSnapshots(bizBefore, hashTree(biz));
      assert(changed.length === 0, `业务项目目录发生变化：${changed.join('、')}`);
      d.push(`业务项目目录 ${bizBefore.size} 个文件前后一致，未生成 node_modules 或 package-lock.json`);
      assert(fileHash(userNpmrc) === npmrcBefore, `用户级 npm 配置 ${userNpmrc} 发生变化`);
      d.push(`用户级 npm 配置 ${userNpmrc} 前后一致`);
    });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }

  scenario('清理与真实全局环境', (d) => {
    assert(!existsSync(tmp), `临时目录未能删除：${tmp}`);
    d.push('临时目录已删除');
    assert(snapshotGlobal() === globalBefore, `真实全局 npm 前缀 ${realPrefix} 的内容发生变化`);
    d.push(`真实全局 npm 前缀 ${realPrefix} 前后一致`);
  });

  const failed = scenarios.filter((s) => !s.ok);
  log(`\n安装冒烟验证：${scenarios.length} 个场景，${scenarios.length - failed.length} 个通过，${failed.length} 个失败。`);
  if (reportPath) {
    mkdirSync(dirname(reportPath), { recursive: true });
    const environment = {
      platform: process.platform,
      arch: process.arch,
      node: process.version,
      npm: run(npmBin, ['--version'], { cwd: repoRoot }).stdout.trim(),
      git: run('git', ['--version'], { cwd: repoRoot }).stdout.trim(),
      minimalPath,
    };
    writeFileSync(reportPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), environment, scenarios }, null, 2)}\n`);
    log(`证据已写入 ${reportPath}`);
  }
  process.exitCode = failed.length === 0 ? 0 : 1;
}

main();
