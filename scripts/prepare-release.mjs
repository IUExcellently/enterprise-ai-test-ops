#!/usr/bin/env node
// 从独立 Git 快照制作候选包，只写明确指定的新目录，不访问制品服务。
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, constants, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const root = fileURLToPath(new URL('..', import.meta.url));
/** @typedef {{ version?: string, license?: string, integrity?: string, dev?: boolean }} LockEntry */
/** @typedef {{ filename: string, version: string, files: {path:string, size:number,mode:number}[], integrity:string }} PackInfo */
const options = parseArgs({ options: { out: { type: 'string' }, commit: { type: 'string' } } }).values;

try {
  if (!options.out || !isAbsolute(options.out) || !options.commit || !/^[0-9a-f]{40}$/.test(options.commit))
    throw new Error('用法：npm run prepare:release -- --out <工作树外的绝对新目录> --commit <完整 Git SHA>');
  const requested = resolve(options.out);
  const out = join(realpathSync(dirname(requested)),basename(requested));
  const relation = relative(realpathSync(root), out);
  if (relation === '' || (!isAbsolute(relation) && !relation.startsWith('..' + sep) && relation !== '..'))
    throw new Error('输出必须位于工作树外。');
  /** @param {string[]} args */
  const git = (args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  if (git(['rev-parse', '--verify', options.commit + '^{commit}']) !== options.commit) throw new Error('Git 提交不匹配。');
  if (git(['status', '--porcelain', '--untracked-files=normal'])) throw new Error('工作树不干净；请先核对待发布代码。');
  const temp = mkdtempSync(join(tmpdir(), 'testops-release-'));
  try {
    const tree = join(temp, 'source');
    const packDest = join(temp, 'pack');
    mkdirSync(tree); mkdirSync(packDest);
    const sourceArchive = join(temp, 'source.tar');
    git(['archive', '--format=tar', '-o', sourceArchive, options.commit]);
    execFileSync('tar', ['-xf', sourceArchive, '-C', tree]);
    /** @type {unknown} */
    const raw_pkg = JSON.parse(readFileSync(join(tree, 'package.json'), 'utf8'));
    const pkg = /** @type {{name:string,version:string}} */ (raw_pkg);
    /** @type {unknown} */
    const raw_lock = JSON.parse(readFileSync(join(tree, 'package-lock.json'), 'utf8'));
    const lock = /** @type {{version:string,packages:Record<string,LockEntry>}} */ (raw_lock);
    if (pkg.name !== 'ai-testops' || !/^\d+\.\d+\.\d+(?:-(?:alpha|beta|rc)\.\d+)?$/.test(pkg.version)
      || pkg.version === '0.0.0' || lock.version !== pkg.version || lock.packages?.['']?.version !== pkg.version)
      throw new Error('候选版本格式非法，或锁文件与包版本不一致。');
    const dependencies = Object.entries(lock.packages).filter(([path,value]) => path && !value.dev).map(([path,value]) => {
      if (!path.startsWith('node_modules/') || !value.version || !value.license || !value.integrity)
        throw new Error('运行时依赖缺少版本、许可证或摘要：' + path);
      return { path, version:value.version, license:value.license, integrity:value.integrity };
    });
    const npmRunner = process.env.npm_execpath;
    if (!npmRunner) throw new Error('请通过 npm run prepare:release 调用。');
    /** @param {string[]} args */
    const npm = (args) => execFileSync(process.execPath, [npmRunner, ...args], { cwd:tree, encoding:'utf8' });
    /** @type {unknown} */
    const rawPack = JSON.parse(npm(['pack','--ignore-scripts','--offline','--json','--pack-destination',packDest]));
    const [info] = /** @type {PackInfo[]} */ (rawPack);
    if (info?.filename !== `ai-testops-${pkg.version}.tgz` || basename(info.filename) !== info.filename || info.version !== pkg.version || !info.files?.length)
      throw new Error('npm 输出的候选包清单不一致。');
    const packed = join(packDest,info.filename);
    const data = readFileSync(packed);
    const manifest = {
      schemaVersion:1, version:pkg.version,
      source:{ commit:options.commit, tree:git(['rev-parse', options.commit + '^{tree}']) },
      builder:{node:process.version,npm:npm(['--version']).trim(),platform:process.platform,arch:process.arch},
      artifact:{file:info.filename,size:data.length,sha256:createHash('sha256').update(data).digest('hex'),integrity:info.integrity},
      files:info.files, runtimeDependencyBaseline:dependencies,
      verification:{status:'not-attested',note:'运行时闭包来自构建锁；消费者实际安装与各平台/远程渠道在独立验证记录中核对。'},
      publication:{status:'not-authorized-by-this-command'},
    };
    mkdirSync(out,{mode:0o700});
    copyFileSync(packed,join(out,info.filename),constants.COPYFILE_EXCL);
    writeFileSync(join(out,'SHA256SUMS'),manifest.artifact.sha256+'  '+info.filename+'\n',{flag:'wx',mode:0o600});
    writeFileSync(join(out,'release-manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx',mode:0o600});
    process.stdout.write(JSON.stringify({ok:true,version:pkg.version,commit:options.commit,sha256:manifest.artifact.sha256})+'\n');
  } finally { rmSync(temp,{recursive:true,force:true}); }
} catch (error) {
  process.stderr.write((error instanceof Error ? error.message : '候选包制作失败')+'\n');
  process.exitCode = 1;
}
