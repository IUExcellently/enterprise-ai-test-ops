#!/usr/bin/env node
// @ts-check
// npm run verify:install：在隔离环境中真实执行各种安装方式，验证预构建产物无需编译、无需开发依赖即可安装运行。
// 用法：node scripts/verify-install.mjs [--report <证据 JSON 输出路径>]
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { checkPackageDocs } from './check-package-docs.mjs';
import { repoRoot } from './lib/build.mjs';
import { hashTree } from './lib/dist-check.mjs';
import {
  createSnapshotRepo,
  diffSnapshots,
  findCachedPackages,
  globalLayout,
  installedPackages,
  isolatedEnv,
  npmBin,
  offlineNpmArgs,
  PUBLIC_REGISTRY,
  run,
  runtimeClosure,
  whichIn,
} from './lib/install-harness.mjs';

/** 仅明确允许公共 Playwright 子路径声明；其它 TypeScript 源码不发布。 */
const PUBLIC_UI_TYPES = new Set(['types/playwright-ui-occlusion.d.ts', 'types/playwright-ui-layout.d.ts', 'types/ui-fidelity.d.ts', 'types/formal-ui-preflight.d.ts', 'types/reviewed-host.d.ts']);
/** 专用 Chrome 工程命令的最小 Python 运行闭包。其它 scripts 不发布。 */
const PUBLIC_BROWSER_SUPPORT = new Set(['scripts/chrome-devtools-session.py', 'scripts/chrome_devices.py', 'scripts/chrome_devtools_batch.py']);
/** 安装目录中不应出现的内容。 */
const FORBIDDEN_IN_INSTALL = [/^openspec\//, /^examples\//, /^scripts\//, /^src\//, /^docs\//, /\.test\.[cm]?[jt]s$/, /__fixtures__/, /\.ts$/, /\.map$/];
/** 随包分发的 Schema 文件。 */
const SCHEMA_FILES = readdirSync(join(repoRoot, 'schemas'))
  .filter((f) => f.endsWith('.schema.json'))
  .sort();
/** 安装目录中必须存在的内容。 */
const REQUIRED_IN_INSTALL = [
  'bin/testops.js',
  'bin/node-version.js',
  'dist/interfaces/cli/main.js',
  'dist/interfaces/cli/browser.js',
  ...PUBLIC_BROWSER_SUPPORT,
  'dist/interfaces/cli/efficient-testing.js',
  'dist/adapters/source-driven/index.js',
  'dist/interfaces/cli/task-snapshot.js',
  'dist/interfaces/cli/reviewed-batch.js',
  'dist/interfaces/cli/ui-fidelity-lab.js',
  'dist/interfaces/cli/joint-report.js',
  'dist/interfaces/service/reviewed-batch-service.js',
  'dist/core/assets/validate.js',
  'dist/adapters/playwright/ui-occlusion.js',
  'dist/adapters/playwright/ui-layout.js',
  ...PUBLIC_UI_TYPES,
  'skills/testops-web-sit/SKILL.md',
  'skills/testops-project-explorer/SKILL.md',
  'contracts/api-plan.schema.json',
  'contracts/README.md',
  'contracts/table-consumer.md',
  'contracts/project-explorer.md',
  ...SCHEMA_FILES.map((f) => `schemas/${f}`),
  'LICENSE',
  'README.md',
  'package.json',
];
/** 安装冒烟用的合法资产样例（取自源仓库，作为输入数据，不进入安装包）。 */
const VALID_ASSETS = join(repoRoot, 'src/core/assets/__fixtures__/valid');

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
  for (const name of ['gate', 'report', 'init', 'doctor', 'setup', 'skills', 'trace', 'draft', 'plan', 'api-plan', 'table-core-consumer', 'table-core-preflight', 'table-batch-preflight', 'project-explore', 'review-bundle', 'task-snapshot', 'regression', 'evidence-retention', 'exception', 'lifecycle', 'browser']) {
    const result = run(cmd, [name, '--help'], { cwd, env });
    assert(result.status === 0 && result.stdout.includes(`testops ${name}`), `安装后的 ${name} 命令不可用`);
  }
  if (process.platform === 'darwin' && whichIn('python3', env.PATH ?? '')) {
    const devices = run(cmd, ['browser', 'devices', '--json'], { cwd, env });
    assert(devices.status === 0, `安装版 browser devices 退出码 ${String(devices.status)}`);
    /** @type {unknown} */
    const raw = JSON.parse(devices.stdout);
    const catalog = /** @type {{defaults?: string[]}} */ (raw);
    assert(JSON.stringify(catalog.defaults) === '["iphone-6s","iphone-6-plus"]',
      '安装版浏览器设备默认配置异常');
    details.push('安装版 browser devices 正常，不启动 Chrome');
  }
  const u = run(cmd, ['no-such-command'], { cwd, env });
  assert(u.status === 2, `未知命令的退出码为 ${String(u.status)}，预期 2`);
  details.push(`testops --version=${expectedVersion}，--help 退出码 0，未知命令退出码 2`);
  const ok = run(cmd, ['validate', VALID_ASSETS, '--json'], { cwd, env });
  assert(ok.status === 0, `validate 合法样例退出码 ${String(ok.status)}，预期 0：${ok.stderr.slice(0, 500)}`);
  /** @type {unknown} */
  const okRaw = JSON.parse(ok.stdout);
  const okReport = /** @type {{ ok: boolean, summary: { documents: number } }} */ (okRaw);
  assert(okReport.ok === true, 'validate 合法样例的 JSON 中 ok 不为 true');
  const bad = join(cwd, '..', `invalid-assets-${Math.random().toString(36).slice(2)}`);
  mkdirSync(bad, { recursive: true });
  writeFileSync(join(bad, 'tc-bad.yaml'), 'schemaVersion: 1\nkind: TestCase\nid: tc-bad\nversion: "1"\n');
  const ko = run(cmd, ['validate', bad, '--json'], { cwd, env });
  rmSync(bad, { recursive: true, force: true });
  assert(ko.status === 1, `validate 非法样例退出码 ${String(ko.status)}，预期 1`);
  /** @type {unknown} */
  const koRaw = JSON.parse(ko.stdout);
  const koReport = /** @type {{ ok: boolean }} */ (koRaw);
  assert(koReport.ok === false, 'validate 非法样例的 JSON 中 ok 不为 false');
  details.push(`validate 合法样例退出码 0（${okReport.summary.documents} 个文档），非法样例退出码 1，两者输出均为可解析的 JSON`);
}

/**
 * 检查安装目录中的 Schema 文件可直接读取，且 $id 与文件名对应的资产种类一致。
 * @param {string} prefix
 * @param {string} pkgName
 * @param {string[]} details
 */
function checkInstalledSchemas(prefix, pkgName, details) {
  const dir = join(globalLayout(prefix).modules, pkgName, 'schemas');
  for (const f of SCHEMA_FILES) {
    /** @type {unknown} */
    const schema = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    const id = /** @type {{ $id?: unknown }} */ (schema).$id;
    const expected = `urn:ai-testops:schema:${f.replace('.schema.json', '')}:1`;
    assert(id === expected, `${f} 的 $id 为 ${String(id)}，预期 ${expected}`);
  }
  details.push(`安装目录中 ${SCHEMA_FILES.length} 个 Schema 文件均可解析，$id 与文件名一致`);
}

/**
 * 检查安装目录的内容：必需文件齐全、不含开发文件、没有安装任何依赖。
 * @param {string} prefix
 * @param {string} pkgName
 * @param {string[]} details
 */
function checkInstalledFiles(prefix, pkgName, details) {
  const dir = join(globalLayout(prefix).modules, pkgName);
  // node_modules 是 npm 装入的运行时依赖，单独按依赖闭包检查；其余是本产品的发布文件
  const files = [...hashTree(dir).keys()].filter((f) => !f.startsWith('node_modules/'));
  const missing = REQUIRED_IN_INSTALL.filter((f) => !files.includes(f));
  const forbidden = files.filter((f) => !PUBLIC_UI_TYPES.has(f) && !PUBLIC_BROWSER_SUPPORT.has(f) && FORBIDDEN_IN_INSTALL.some((re) => re.test(f)));
  assert(missing.length === 0, `安装目录缺少：${missing.join('、')}`);
  assert(forbidden.length === 0, `安装目录包含不应分发的文件：${forbidden.join('、')}`);
  const installed = installedPackages(join(dir, 'node_modules'));
  const expected = closure.map((c) => `${c.name}@${c.version}`).sort();
  assert(JSON.stringify(installed) === JSON.stringify(expected), `安装的依赖为 ${installed.join('、') || '无'}，预期恰好是运行时依赖闭包 ${expected.join('、')}`);
  details.push(`安装目录 ${files.length} 个产品文件，必需文件齐全，无源码/测试/夹具/OpenSpec/示例/source map`);
  details.push(`node_modules 恰好是运行时依赖闭包：${installed.join('、')}`);
}

/** 运行时依赖闭包，取自 package-lock.json。 */
const closure = runtimeClosure(JSON.parse(readFileSync(join(repoRoot, 'package-lock.json'), 'utf8')));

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
  // 预置缓存只包含运行时依赖闭包；每个安装场景复制一份，互不影响
  const provisionCache = join(tmp, 'cache-provisioned');
  const fresh = () => {
    i += 1;
    const cache = join(tmp, `cache-${i}`);
    if (existsSync(provisionCache)) cpSync(provisionCache, cache, { recursive: true });
    return { prefix: join(tmp, `prefix-${i}`), cache };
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
    log(`  安装一律使用 --offline 与只含运行时依赖闭包的预置缓存；PATH ${minimalPath ? '已最小化' : '未最小化（Windows）'}；全局 tsc ${whichIn('tsc', env['PATH'] ?? '') ? '可见' : '不可见'}`);
    log(`  快照仓库中 node_modules ${existsSync(join(repo, 'node_modules')) ? '存在' : '不存在'}`);

    scenario('预置运行时依赖缓存（唯一的网络访问）', (d) => {
      for (const c of closure) {
        const r = run(npmBin, ['cache', 'add', `${c.name}@${c.version}`, '--cache', provisionCache, '--registry', PUBLIC_REGISTRY], { cwd: tmp, env });
        assert(r.status === 0, `下载 ${c.name}@${c.version} 失败（退出码 ${String(r.status)}），需要能访问 ${PUBLIC_REGISTRY}：${r.stderr.slice(0, 500)}`);
      }
      const cachedDev = findCachedPackages(provisionCache, devDeps);
      assert(cachedDev.length === 0, `预置缓存中出现了开发依赖：${cachedDev.join('、')}`);
      d.push(`从 ${PUBLIC_REGISTRY} 预置 ${closure.length} 个运行时依赖：${closure.map((c) => `${c.name}@${c.version}`).join('、')}`);
    });

    scenario('Git 安装（无需编译、无需开发依赖、离线安装运行时依赖）', (d) => {
      const { prefix, cache } = fresh();
      const r = run(npmBin, ['install', '-g', ...offlineNpmArgs(prefix, cache), gitUrl], { cwd: biz, env });
      assert(r.status === 0, `npm install 退出码 ${String(r.status)}：${r.stderr.slice(0, 2000)}`);
      const cached = findCachedPackages(cache, devDeps);
      assert(cached.length === 0, `临时缓存中出现了开发依赖：${cached.join('、')}`);
      d.push('临时缓存中没有任何开发依赖的下载记录');
      checkInstalledFiles(prefix, pkg.name, d);
      checkInstalledSchemas(prefix, pkg.name, d);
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
      const r1 = run(npmBin, ['install', '-g', ...offlineNpmArgs(pinned.prefix, pinned.cache), `${url2}#${snap.sha}`], { cwd: biz, env });
      assert(r1.status === 0, `按 Commit 安装退出码 ${String(r1.status)}：${r1.stderr.slice(0, 2000)}`);
      smokeCli(pinned.prefix, env, biz, pkg.version, d);
      d.push(`按 Commit ${snap.sha.slice(0, 12)} 安装得到版本 ${pkg.version}`);

      const head = fresh();
      const r2 = run(npmBin, ['install', '-g', ...offlineNpmArgs(head.prefix, head.cache), url2], { cwd: biz, env });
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
      const forbidden = paths.filter((p) => !PUBLIC_UI_TYPES.has(p) && !PUBLIC_BROWSER_SUPPORT.has(p) && FORBIDDEN_IN_INSTALL.some((re) => re.test(p)));
      const missing = REQUIRED_IN_INSTALL.filter((f) => !paths.includes(f));
      assert(forbidden.length === 0, `tarball 包含不应发布的文件：${forbidden.join('、')}`);
      assert(missing.length === 0, `tarball 缺少：${missing.join('、')}`);
      tarball = join(packDir, info.filename);
      d.push(`tarball ${info.filename}，${paths.length} 个文件：${paths.join(', ')}`);
      d.push(`SHA-256 ${sha256(tarball)}`);
      d.push(`npm integrity ${info.integrity}`);
    });

    scenario('本地 tarball 安装（离线安装运行时依赖）', (d) => {
      const tb = tarball;
      assert(tb !== undefined, '前一场景未生成 tarball');
      const { prefix, cache } = fresh();
      const r = run(npmBin, ['install', '-g', ...offlineNpmArgs(prefix, cache), tb], { cwd: biz, env });
      assert(r.status === 0, `npm install 退出码 ${String(r.status)}：${r.stderr.slice(0, 2000)}`);
      checkInstalledFiles(prefix, pkg.name, d);
      checkInstalledSchemas(prefix, pkg.name, d);
      smokeCli(prefix, env, biz, pkg.version, d);
      const packageDir = join(globalLayout(prefix).modules, pkg.name);
      const publicUi = run(process.execPath, ['--input-type=module', '-e',
        "import {measureHorizontalOverflow} from 'ai-testops/playwright/ui-layout'; if (typeof measureHorizontalOverflow !== 'function') process.exit(1);"],
      { cwd: packageDir, env });
      assert(publicUi.status === 0, '安装后无法使用公开横向溢出子路径');
      const fidelity = run(process.execPath, ['--input-type=module', '-e',
        "import {compareUiFidelity,uiFidelityReviewBytes} from 'ai-testops/ui-reference/fidelity'; if ([compareUiFidelity,uiFidelityReviewBytes].some(x => typeof x !== 'function')) process.exit(1);"], {cwd:packageDir,env});
      assert(fidelity.status === 0, '安装后无法使用 UI 高保真公共契约');
      const safePreflight = run(process.execPath, ['--input-type=module', '-e',
        "import {preflightFormalUi} from 'ai-testops/ui-reference/formal-preflight'; import {inspectReviewedHostReadiness,preflightReviewedV6Catalog} from 'ai-testops/reviewed-host'; if ([preflightFormalUi,inspectReviewedHostReadiness,preflightReviewedV6Catalog].some(x => typeof x !== 'function')) process.exit(1);"], {cwd:packageDir,env});
      assert(safePreflight.status === 0, '安装后无法解析正式 UI、V6 目录或托管者只读预检入口');
      const apiContract = run(process.execPath, ['--input-type=module', '-e',
        "import {readFileSync} from 'node:fs'; const uri=import.meta.resolve('ai-testops/contracts/api-plan.schema.json'); const schema=JSON.parse(readFileSync(new URL(uri),'utf8')); if(schema.$id!=='urn:ai-testops:contract:api-plan:1'||schema.properties?.version?.const!==1) process.exit(1);"],
      { cwd: packageDir, env });
      assert(apiContract.status === 0, '安装后无法解析受限 API 计划 v1 的公开子路径');
      d.push('已从实际安装包通过 npm 子路径解析并读回受限 API 计划 v1 JSON Schema。');

      const productFiles = [...hashTree(packageDir).keys()].filter((f) => !f.startsWith('node_modules/'));
      const broken = checkPackageDocs(productFiles, (file) => readFileSync(join(packageDir, file), 'utf8'));
      assert(!broken.length, '实际安装包内文档断链：' + broken.join('、'));
      const consumer = join(realpathSync(tmp), 'fresh-consumer');
      mkdirSync(consumer);
      const { cmd } = globalLayout(prefix);
      const sourceProbe = join(consumer, 'testops-source-probe.ts');
      writeFileSync(sourceProbe, 'export const visit = () => fetch("/api/visits");\n', {flag:'wx'});
      const sourceCli = run(cmd, ['efficient-test','source','--project',consumer,'testops-source-probe.ts'], {cwd:consumer,env});
      assert(sourceCli.status===0, '实际安装的源码 AST CLI 不可用：' + sourceCli.stderr);
      /** @type {unknown} */
      const parsedHints=JSON.parse(sourceCli.stdout);
      const hints=/** @type {{canExecute:boolean,snapshot:{files:{facts:{kind:string,name:string}[]}[]}}} */ (parsedHints);
      assert(hints.canExecute===false && hints.snapshot.files[0]?.facts.some(
        /** @param {{kind:string,name:string}} fact */
        fact=>fact.kind==='api' && fact.name==='/api/visits'), '安装版没有实际解析源码 API 线索');
      d.push('安装版源码索引使用运行时解析器读取固定合成文件，不执行。');
      for (const apply of [false,true,true]) {
        const args = ['setup','--project',consumer,'--tool','codex','--json',...(apply ? ['--apply'] : [])];
        const result = run(cmd, args, { cwd: consumer, env });
        assert(result.status === 0, '安装包 setup 失败：' + (result.stderr || result.stdout).slice(0,1000));
        assert(existsSync(join(consumer,'.testops')) === apply, 'setup 预演或实际写入状态错误');
      }
      const batchCli = run(cmd, ['reviewed-batch','--help'], {cwd:consumer,env});
      assert(batchCli.status===0 && batchCli.stdout.includes('断开不得重发提交'), '实际安装的受控批次命令不可用');
      const fidelityCli = run(cmd, ['ui-fidelity-lab','--help'], {cwd:consumer,env});
      assert(fidelityCli.status===0 && fidelityCli.stdout.includes('内置离线合成'), '实际安装的高保真工程命令不可用');
      const jointCli = run(cmd, ['joint-report','--help'], {cwd:consumer,env});
      assert(jointCli.status===0 && jointCli.stdout.includes('不授予或重算任何门禁'), '实装联合报告命令不可用');
      const reviewedHost = run(process.execPath, ['--input-type=module', '-e',
        "import {readReviewedBatchHandoff,startReviewedForegroundHost} from 'ai-testops/reviewed-host'; if ([readReviewedBatchHandoff,startReviewedForegroundHost].some(x=>typeof x!=='function')) process.exit(1);"], {cwd:packageDir,env});
      assert(reviewedHost.status===0, '安装后无法导入受信前台宿主 SDK');
      const explorerName='testops-project-explorer';
      for(const m of ['explorer-lab-broker.js','explorer-lab-client.js'])
        assert(existsSync(join(packageDir,'dist','interfaces','mcp',m)),'独立合成服务或客户端未进入实际安装包');
      const labConfig=run(cmd,['project-explore','qoder-lab-config','--json'],{cwd:consumer,env});
      assert(labConfig.status===0,'实际安装包缺少 Qoder 合成实验配置生成入口');
      /** @type {unknown} */
      const rawLabConfig=JSON.parse(labConfig.stdout);
      const mcpServer=/** @type {{mcpServers?:Record<string,{args?:string[]}>}} */(rawLabConfig)?.mcpServers;
      const serverArgs=mcpServer?.['testops-explorer-lab']?.args;
      assert(mcpServer && Object.keys(mcpServer).length===1 && serverArgs?.length===2 &&
        serverArgs[1]==='--synthetic-only' && existsSync(serverArgs[0]??''),'安装后的合成桥入口无效或不限定合成模式');

      const explorerPreview=run(cmd,['project-explore','blackbox-plan','inert-fixture.invalid','--json'],{cwd:consumer,env});
      assert(explorerPreview.status===0&&explorerPreview.stdout.includes('"requests":0')&&
        explorerPreview.stdout.includes('"authorization":"not-granted"'),'已安装探索命令没有返回零请求待审核入口');
      const explorerRoute=run(cmd,['project-explore','route','帮我按域名生成测试用例','--inputs','url','--json'],{cwd:consumer,env});
      assert(explorerRoute.status===0&&explorerRoute.stdout.includes('"mode":"blackbox"')&&
        explorerRoute.stdout.includes('"networkRequests":0'),'已安装探索意图分流未选黑盒或没有明确零请求');
      const graphInput=join(consumer,'synthetic-states.json');
      const state={routeId:'market',roleId:'guest',viewportId:'pc',regions:['main'],controls:['detail']};
      writeFileSync(graphInput,JSON.stringify({version:1,targetId:'synthetic-market',maxStates:2,maxSteps:1,
        observations:[{...state,facets:['closed']},{...state,facets:['open']}],actions:['detail']}));
      const savedGraph=run(cmd,['project-explore','state-import',graphInput,'--save','--json'],{cwd:consumer,env});
      assert(savedGraph.status===0,'安装包无法保存合成状态图');
      /** @type {unknown} */
      const graphReceipt=JSON.parse(savedGraph.stdout);
      assert(graphReceipt!==null && typeof graphReceipt==='object' && 'artifactId' in graphReceipt &&
        typeof graphReceipt.artifactId==='string' && /^sha256:[0-9a-f]{64}$/.test(graphReceipt.artifactId),'安装包状态图摘要无效');
      const artifactId=graphReceipt.artifactId;
      const resumed=run(cmd,['project-explore','state-resume',artifactId,'--json'],{cwd:consumer,env});
      assert(resumed.status===0&&resumed.stdout.includes('"authorizationInherited":false')&&
        resumed.stdout.includes('"executed":false'),'安装包恢复状态图未保持待审边界');
      const featuresFile=join(consumer,'business-map.json');
      writeFileSync(featuresFile,JSON.stringify({version:1,features:[]}));
      const businessMap=run(cmd,['project-explore','business-map',artifactId,featuresFile,'--json'],{cwd:consumer,env});
      assert(businessMap.status===0&&businessMap.stdout.includes('"totalSystemCoverage":"unknown"')&&
        businessMap.stdout.includes('"observedStates":2')&&businessMap.stdout.includes('"passed":0'),'安装包业务地图改变了覆盖或过关语义');
      d.push('实际安装包支持域名预审、状态图恢复和离线业务地图，未继承授权或虚报通过。');

      /** @type {[string,string[],string][]} */
      const explorerSteps= [['install',['--dry-run'],'planned'],['install',[],'installed'],['install',[],'present'],['status',[],'present'],['uninstall',['--apply'],'removed']];
      for(const [mode,flags,state] of explorerSteps){
        const invocation=run(cmd,['skills',String(mode),'--project',consumer,'--tool','codex','--skill',explorerName,'--json',...flags],{cwd:consumer,env});
        /** @type {unknown} */
        const receipt=invocation.status===0 ? JSON.parse(invocation.stdout) : undefined;
        assert(receipt!==null && typeof receipt==='object' && 'state' in receipt && receipt.state===state,'安装包探索 Skill 生命周期失败：'+mode);
      }
      assert(existsSync(join(consumer,'.agents','skills','testops-web-sit','SKILL.md')),'探索 Skill 生命周期影响原有 Skill');
      const casesCsv = join(consumer,"cases.csv"), casesMap = join(consumer,"mapping.json"), casesDraft = join(consumer,"cases-draft");
      cpSync(join(repoRoot,"examples","spreadsheet-market","cases.csv"),casesCsv);
      cpSync(join(repoRoot,"examples","spreadsheet-market","mapping.json"),casesMap);
      const beforeCases = sha256(casesCsv);
      for(const apply of [false,true]){
        const invocation = run(cmd,["import-cases",casesCsv,"--mapping",casesMap,"--json",...(apply?["--out",casesDraft,"--apply"]:[])],{cwd:consumer,env});
        assert(invocation.status===0,"安装包表格导入失败："+(invocation.stdout||invocation.stderr).slice(0,1000));
        /** @type {unknown} */
        const rawIntake=JSON.parse(invocation.stdout);
        const intake=/** @type {{dryRun:boolean,summary:{includedRows:number,excludedSteps:number,executable:boolean,approved:boolean}}} */(rawIntake);
        assert(intake.dryRun===!apply && intake.summary.includedRows===1 && intake.summary.excludedSteps===1 &&
          intake.summary.executable===false && intake.summary.approved===false,"安装包表格范围错误");
        assert(existsSync(casesDraft)===apply,"安装包表格预演写入或实际导入缺失");
      }
      const caseValidation=run(cmd,["validate",join(casesDraft,"assets"),"--json"],{cwd:consumer,env});
      assert(caseValidation.status===0 && sha256(casesCsv)===beforeCases,"安装包导入资产无效或修改原始表格");
      d.push("独立消费者已从安装包运行 CSV 预演、实际导入及 validate；源摘要不变，不产生运行记录。");
      const batchMap=join(consumer,'batch-map.json'), batchDraft=join(consumer,'batch-draft');
      /** @type {unknown} */
      const singleMap=JSON.parse(readFileSync(casesMap,'utf8'));
      writeFileSync(batchMap,JSON.stringify({version:1,mappings:[singleMap]}));
      const batch=run(cmd,['import-cases',casesCsv,'--batch-mapping',batchMap,'--out',batchDraft,'--apply','--json'],{cwd:consumer,env});
      assert(batch.status===0 && batch.stdout.includes('"mode":"batch-draft"') &&
        existsSync(join(batchDraft,'batch-manifest.json')) && !existsSync(join(batchDraft,'runs')) && sha256(casesCsv)===beforeCases,
      '已安装 CLI 的 CSV 批次接入失败或产生运行记录');
      d.push('安装隔离环境的多表映射入口已用合成 CSV 验证，未产生运行记录。');
      const batchAssets=join(batchDraft,'assets'),batchRuns=join(batchDraft,'runs');
      mkdirSync(batchRuns);
      cpSync(join(VALID_ASSETS,'quality-gates','gate-release.yaml'),join(batchAssets,'gate-release.yaml'));
      const [batchCase]=readdirSync(join(batchAssets,'test-cases'));
      assert(typeof batchCase==='string'&&batchCase.endsWith('.json'),'未生成批次用例');
      const batchCaseFile=join(consumer,'batch-case.json'), batchReceipt=join(consumer,'batch-review.json');
      writeFileSync(batchCaseFile,JSON.stringify({version:1,assets:'batch-draft/assets',runsDir:'batch-draft/runs',
        source:basename(casesCsv),manifest:'batch-draft/sheets/sheet-1/import-manifest.json',caseId:batchCase.slice(0,-5),
        gateId:'gate-release',target:'http://127.0.0.1:43162/',fixtureDigests:['a','b','c'].map(x=>'sha256:'+x.repeat(64)),
        allowedAssets:[{path:'/',sha256:'a'.repeat(64)},{path:'/assets/index-smoke.js',sha256:'b'.repeat(64)}]}));
      writeFileSync(batchReceipt,JSON.stringify({version:1,batchId:'install-smoke',mapping:basename(batchMap),
        deadlineMs:Date.now()+60000,maxCases:1,maxUnits:4,
        cases:[{input:basename(batchCaseFile),dependsOn:[],timeoutMs:5000,excludedExpectedLines:[]}]}));
      const beforeBatchReview=hashTree(consumer);
      const reviewed=run(cmd,['table-batch-preflight',batchReceipt,'--json'],{cwd:consumer,env});
      assert(reviewed.status===0&&reviewed.stdout.includes('"outcome":"review-required"')&&reviewed.stdout.includes('"browserStarted":false')&&
        !diffSnapshots(beforeBatchReview,hashTree(consumer)).length,'安装包固定批次预审失败或更改目录');
      d.push('已安装 CLI 从原 CSV 与映射只读重算批次审核绑定，不启动浏览器。');


      /** @param {string} tablePath @param {string} drafts @param {string} label */
      const verifyTablePreflight = (tablePath, drafts, label) => {
        const assets=join(drafts,'assets'), runs=join(drafts,'runs'), receipt=join(consumer,label+'-preflight.json');
        mkdirSync(runs);
        cpSync(join(VALID_ASSETS,'quality-gates','gate-release.yaml'),join(assets,'gate-release.yaml'));
        const cases=readdirSync(join(assets,'test-cases'));
        const [caseFile]=cases;
        assert(cases.length===1 && typeof caseFile==='string' && caseFile.endsWith('.json'),'审核交接应只含一条生成用例');
        const input={version:1,assets:basename(drafts)+'/assets',runsDir:basename(drafts)+'/runs',source:basename(tablePath),
          manifest:basename(drafts)+'/import-manifest.json',caseId:caseFile.slice(0,-5),gateId:'gate-release',
          target:'http://127.0.0.1:43162/',fixtureDigests:['a','b','c'].map(x=>'sha256:'+x.repeat(64)),
          allowedAssets:[{path:'/',sha256:'a'.repeat(64)},{path:'/assets/index-smoke.js',sha256:'b'.repeat(64)}]};
        writeFileSync(receipt,JSON.stringify(input));
        const before=hashTree(consumer);
        const preflight=run(cmd,['table-core-preflight',receipt,'--json'],{cwd:consumer,env});
        assert(preflight.status===0,'安装后表格审核交接失败：'+(preflight.stdout||preflight.stderr).slice(0,300));
        /** @type {unknown} */
        const result=JSON.parse(preflight.stdout);
        const review=/** @type {{executionDigest:string,outcome:string,authorization:string,executed:boolean,browserStarted:boolean,fixtureVerification:string,scope:{sourceDigest:string}}} */(result);
        assert(review.outcome==='review-required' && review.authorization==='not-granted' && review.executed===false &&
          review.browserStarted===false && review.fixtureVerification==='declared-only' &&
          /^sha256:[0-9a-f]{64}$/u.test(review.executionDigest) && review.scope.sourceDigest==='sha256:'+sha256(tablePath),
        '安装后的审核状态、绑定摘要或来源摘要不符');
        const repeat=run(cmd,['table-core-preflight',receipt,'--json'],{cwd:consumer,env});
        assert(repeat.status===0 && repeat.stdout===preflight.stdout,'重复只读预检结果不一致');
        assert(!diffSnapshots(before,hashTree(consumer)).length && !readdirSync(runs).length,'只读预检改写了消费者工作区');
        writeFileSync(receipt,JSON.stringify({...input,approval:true}));
        const rejected=run(cmd,['table-core-preflight',receipt,'--json'],{cwd:consumer,env});
        assert(rejected.status===1 && rejected.stdout.includes('table-core-preflight-rejected') && !readdirSync(runs).length,
          '安装后的审核命令未拒绝越界的审批字段');
        d.push(label+'：已安装 CLI 生成可重复的待审绑定，不启动浏览器、不写入运行；拒绝额外审批字段。');
        const fixtureResponse=run(cmd,['table-core-consumer','--fixture'],{cwd:consumer,env});
        assert(fixtureResponse.status===0,'安装后的消费者夹具命令失败');
        /** @type {unknown} */
        const rawFixture=JSON.parse(fixtureResponse.stdout);
        const fixture=/** @type {{allowedAssets:unknown[],fixtureDigests:string[]}} */(rawFixture);
        writeFileSync(receipt,JSON.stringify({...input,...fixture,fixture:undefined,reportVersion:undefined,authorization:undefined}));
        const mapName=label==='CSV'?'mapping.json':'xlsx-map.json';
        // 正式 XLSX 使用系统 Python，不借助普通导入的自定义解释器。
        if(label==='CSV'||process.platform==='darwin'&&existsSync('/usr/bin/python3')){
          const prepared=run(cmd,['table-core-consumer',receipt,'--mapping',mapName,'--prepare-case'],{cwd:consumer,env});
          assert(prepared.status===0 && prepared.stdout.includes('"caseAsset"') && prepared.stdout.includes('"status":"draft"') &&
            !readdirSync(runs).length,'安装后的消费者用例绑定失败：'+(prepared.stdout||prepared.stderr).slice(0,300));
          const wrongMapping=run(cmd,['table-core-consumer',receipt,'--mapping',basename(receipt),'--prepare-case'],{cwd:consumer,env});
          assert(wrongMapping.status===1 && !readdirSync(runs).length,'消费者未拒绝漂移映射');
          d.push(label+'：实际安装后使用内置夹具准备待审用例，错误映射拒绝，未执行正式运行。');
        }

      };
      verifyTablePreflight(casesCsv,casesDraft,'CSV');
      // 使用公开合成夹具产生全新工作簿，随后只调用已经安装到独立前缀的 CLI。
      const configuredPython = process.env.TESTOPS_XLSX_PYTHON;
      const pythonPaths = configuredPython ? [configuredPython] : process.platform === 'win32'
        ? [resolve(process.env.SystemRoot ?? 'C:/Windows', 'py.exe')]
        : ['/opt/homebrew/bin/python3','/usr/local/bin/python3','/usr/bin/python3'];
      const python = pythonPaths.find(path => isAbsolute(path) && existsSync(path));
      if (!python) {
        assert(!configuredPython, '明确指定的 TESTOPS_XLSX_PYTHON 不是可用的绝对路径');
        d.push('XLSX 独立安装验证：跳过，未找到可选 Python 3；不得计为 XLSX 验收通过。');
      } else {
        const xlsx = join(consumer,'synthetic.xlsx'), map = join(consumer,'xlsx-map.json'), draft = join(consumer,'xlsx-draft');
        const make = run(python,[...(process.platform==='win32' && python.toLowerCase().endsWith('\\py.exe')?['-3']:[]),
          '-I','-S','-B',join(repoRoot,'examples','spreadsheet-market','create-workbook.py'),xlsx,map],{cwd:consumer,env});
        assert(make.status===0,'生成独立合成 XLSX 失败：'+make.stderr.slice(0,500));
        const inputHash=sha256(xlsx), mapHash=sha256(map);
        for (const apply of [false,true]) {
          const r=run(cmd,['import-cases',xlsx,'--mapping',map,'--json',...(apply?['--out',draft,'--apply']:[])],
            {cwd:consumer,env:{...env,TESTOPS_XLSX_PYTHON:python}});
          assert(r.status===0,'安装包 XLSX 导入失败：'+(r.stdout||r.stderr).slice(0,1000));
          /** @type {unknown} */
          const rawXlsx=JSON.parse(r.stdout);
          const result=/** @type {{dryRun:boolean,summary:{includedRows:number,excludedSteps:number,approved:boolean,executable:boolean}}} */(rawXlsx);
          assert(result.dryRun===!apply && result.summary.includedRows===1 && result.summary.excludedSteps===1 &&
            result.summary.approved===false && result.summary.executable===false && existsSync(draft)===apply,
            'XLSX 预演写入、草案缺失或范围不符');
        }
        assert(run(cmd,['validate',join(draft,'assets'),'--json'],{cwd:consumer,env}).status===0 &&
          sha256(xlsx)===inputHash && sha256(map)===mapHash,'XLSX 草案资产无效或修改原始输入');
        verifyTablePreflight(xlsx,draft,'XLSX');
        d.push('XLSX 独立安装验证：预演、实际导入及 validate 通过；工作簿与映射 SHA-256 不变，草案未经批准且不可执行。');
      }
      const skill = readFileSync(join(consumer,'.agents','skills','testops-web-sit','SKILL.md'),'utf8');
      const blocks = [...skill.matchAll(/^```json\r?\n([\s\S]*?)^```/gm)].map((m) => m[1]);
      assert(blocks.length === 2 && blocks[0] && blocks[1], '独立安装的 Skill 缺少完整的两个合成输入样例');
      const outline = join(consumer,'outline.json'), plan = join(consumer,'plan.json'), dest = join(consumer,'review-draft');
      const apiPlan = join(consumer, 'rooms.plan.json');
      cpSync(join(repoRoot,'openspec','changes','archive','2026-12-10-add-declarative-api-plans','rooms-example.json'),apiPlan);
      const apiPreview = run(cmd, ['api-plan',apiPlan,'--preview'], {cwd:consumer,env});
      /** @type {unknown} */
      const rawApiResult = JSON.parse(apiPreview.stdout);
      const apiResult = /** @type {{outcome?:string,executed?:boolean}} */ (rawApiResult);
      assert(apiPreview.status === 0 && apiResult.outcome === 'review-required' && apiResult.executed === false,
        '已安装 CLI 未能只读预演公开 v1 样例');
      writeFileSync(outline,blocks[0]); writeFileSync(plan,blocks[1]);
      const webReview = run(cmd,['web-plan-review',plan,'--target','http://127.0.0.1:43129/profile',
        '--viewport','375x900','--viewport','1280x900','--json'],{cwd:consumer,env});
      /** @type {unknown} */
      const rawWebReview = JSON.parse(webReview.stdout);
      const webReceipt = /** @type {{outcome?:string,authorization?:string,executed?:boolean,browserStarted?:boolean}} */ (rawWebReview);
      assert(webReview.status===0 && webReceipt.outcome==='review-only' && webReceipt.authorization==='not-granted' &&
        webReceipt.executed===false && webReceipt.browserStarted===false,'安装后的 Web 预审没有保持只读边界');
      d.push('已安装 CLI 的 Web 审核成功；无批准、不启动浏览器。');
      for (const args of [['draft',outline,'--out',dest,'--dry-run','--json'],['plan',plan,'--preview','--json'],['draft',outline,'--out',dest,'--json'],['validate',dest,'--json'],['trace',dest,'--json']]) {
        const result = run(cmd,args,{cwd:consumer,env});
        assert(result.status === 0, '安装包样例失败：' + args[0] + ' ' + result.stderr);
      }
      d.push('独立项目只用安装包完成接入预演、两次应用、从实际安装 Skill 提取两份示例、draft/validate/trace 与 plan 预演；不等同于浏览器或宿主模型实跑。');
    });

    if (process.env.TESTOPS_INDEPENDENT_API_LIVE === '1') {
      scenario('同源已安装包的独立 API 合成应用验收', (d) => {
        assert(tarball !== undefined, '缺少同源临时 tarball');
        const { prefix, cache } = fresh();
        const install = run(npmBin, ['install', '-g', ...offlineNpmArgs(prefix, cache), tarball], { cwd: biz, env });
        assert(install.status === 0, '独立验收安装失败：' + install.stderr.slice(0, 1500));
        const consumer = join(realpathSync(tmp), 'independent-api-consumer');
        mkdirSync(consumer);
        const installedBin = join(globalLayout(prefix).modules, pkg.name, 'bin', 'testops.js');
        const pilot = run(process.execPath, [join(repoRoot,'scripts','verify-independent-api.mjs'),installedBin,consumer],
          { cwd: consumer, env,timeoutMs:120_000 });
        assert(pilot.status === 0, '独立验收失败：' + (pilot.stderr || pilot.stdout).slice(0, 2500));
        d.push(pilot.stdout.trim());
      });
    }

    scenario('重复安装（幂等）', (d) => {
      const { prefix, cache } = fresh();
      assert(tarball !== undefined, '缺少同源 tarball');
      const digest = sha256(tarball);
      for (const round of [1, 2]) {
        assert(sha256(tarball) === digest, '重复安装前候选字节已变化');
        const r = run(npmBin, ['install', '-g', ...offlineNpmArgs(prefix, cache), tarball], { cwd: biz, env });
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
      const r = run(npmBin, ['install', '-g', ...offlineNpmArgs(prefix, cache), target], { cwd: biz, env, timeoutMs: 60_000 });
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
      runtimeDependencies: closure.map((c) => `${c.name}@${c.version}`),
    };
    writeFileSync(reportPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), environment, scenarios }, null, 2)}\n`);
    log(`证据已写入 ${reportPath}`);
  }
  process.exitCode = failed.length === 0 ? 0 : 1;
}

main();
