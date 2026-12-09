// @ts-check
// 安装清单检查的纯逻辑部分，规则依据 docs/adr/0003-distribution-via-git.md。

/**
 * 会让 npm（pacote）在 Git 安装时克隆后执行依赖安装与构建的脚本名，
 * 来源：pacote 19 lib/git.js #prepareDir。install 类脚本在用户安装时还会直接执行。
 */
export const FORBIDDEN_SCRIPTS = ['prepare', 'prepack', 'preinstall', 'install', 'postinstall', 'build'];

/** 运行时依赖中不允许出现的来源：Git、GitHub 简写、本地路径、链接、URL 与 tarball。 */
const NON_REGISTRY_SPEC = /^(git(\+[a-z]+)?:|git@|github:|gitlab:|bitbucket:|file:|link:|https?:)|\.t(ar\.)?gz$|^[\w.-]+\/[\w.-]+(#.*)?$/i;

/** 精确版本号：x.y.z，可带预发布标识。范围、标签、通配都不是精确版本。 */
const EXACT_VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;

/**
 * 取依赖声明中的版本部分：npm 别名写法 npm:<包名>@<版本> 取最后一个 @ 之后的内容。
 * @param {string} spec
 */
function versionPart(spec) {
  return spec.startsWith('npm:') ? spec.slice(spec.lastIndexOf('@') + 1) : spec;
}

/**
 * 收集包清单中所有入口引用的文件路径（去掉开头的 ./）。
 * @param {Record<string, unknown>} manifest
 * @returns {{ field: string, target: string }[]}
 */
export function collectEntryPoints(manifest) {
  /** @type {{ field: string, target: string }[]} */
  const out = [];
  /** @param {string} field @param {unknown} v */
  const add = (field, v) => {
    if (typeof v === 'string') out.push({ field, target: v.replace(/^\.\//, '') });
  };
  const bin = manifest['bin'];
  if (typeof bin === 'string') add('bin', bin);
  else if (bin && typeof bin === 'object') for (const [k, v] of Object.entries(bin)) add(`bin.${k}`, v);
  add('main', manifest['main']);
  add('types', manifest['types']);
  add('typings', manifest['typings']);
  /** @param {string} path @param {unknown} v */
  const walkExports = (path, v) => {
    if (typeof v === 'string') add(path, v);
    else if (v && typeof v === 'object') for (const [k, c] of Object.entries(v)) walkExports(`${path}[${JSON.stringify(k)}]`, c);
  };
  if (manifest['exports'] !== undefined) walkExports('exports', manifest['exports']);
  return out;
}

/**
 * @param {object} input
 * @param {Record<string, unknown>} input.manifest package.json 内容
 * @param {string[]} input.packedFiles `npm pack --dry-run` 得到的真实发布文件清单
 * @param {(relPath: string) => boolean} input.exists 仓库根目录下文件是否存在
 * @returns {string[]} 问题列表
 */
export function checkPackageManifest({ manifest, packedFiles, exists }) {
  /** @type {string[]} */
  const problems = [];
  const scripts = /** @type {Record<string, unknown>} */ (manifest['scripts'] ?? {});
  for (const s of FORBIDDEN_SCRIPTS) {
    if (Object.hasOwn(scripts, s)) {
      problems.push(`禁止声明 "${s}" 脚本：它会让 npm 在 Git 安装时克隆后安装开发依赖并执行构建（或在用户安装时执行），而全局 Git 安装下开发依赖不会被安装`);
    }
  }
  if (manifest['workspaces'] !== undefined) {
    problems.push('禁止声明 "workspaces"：它会触发 Git 安装时的依赖准备，且子包无法随 Git 安装被解析');
  }
  if (exists('binding.gyp') || manifest['gypfile'] === true) {
    problems.push('禁止在根目录放置 binding.gyp 或声明 gypfile：它会让用户安装时执行本地编译');
  }
  if (!Array.isArray(manifest['files']) || manifest['files'].length === 0) {
    problems.push('必须声明 "files" 白名单，避免把开发文件发布出去');
  }

  const packed = new Set(packedFiles);
  const entries = collectEntryPoints(manifest);
  if (!entries.some((e) => e.field.startsWith('bin'))) problems.push('缺少 "bin" 命令入口');
  for (const e of entries) {
    if (!exists(e.target)) problems.push(`入口 ${e.field} 指向的文件不存在：${e.target}`);
    else if (!packed.has(e.target)) problems.push(`入口 ${e.field} 指向的文件不在发布文件清单中：${e.target}`);
  }

  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    const deps = /** @type {Record<string, unknown>} */ (manifest[field] ?? {});
    for (const [name, spec] of Object.entries(deps)) {
      if (typeof spec === 'string' && NON_REGISTRY_SPEC.test(spec.trim())) {
        problems.push(`${field}.${name} 使用了非注册表来源 "${spec}"：运行时依赖必须来自 npm 注册表或企业镜像，便于固定版本和完整性校验`);
      } else if (field !== 'peerDependencies' && (typeof spec !== 'string' || !EXACT_VERSION.test(versionPart(spec.trim())))) {
        // Git 安装时 package-lock.json 对安装方不生效，直接依赖只能靠精确版本号固定（design D14）
        problems.push(`${field}.${name} 的版本 "${String(spec)}" 不是精确版本号：运行时依赖必须使用精确版本，例如 1.2.3，不能使用 ^、~、范围或标签`);
      }
    }
  }
  return problems;
}
