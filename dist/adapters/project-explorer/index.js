import { createHash } from 'node:crypto';
import { constants, closeSync, fstatSync, lstatSync, openSync, opendirSync, readSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { canonicalJson } from '../../core/assets/digest.js';
const limits = { files: 256, entries: 4096, depth: 8, perFileBytes: 65536, totalBytes: 2097152, facts: 1024 };
const hash = (s) => 'sha256:' + createHash('sha256').update(s).digest('hex');
const known = { vue: 'Vue', react: 'React', '@angular/core': 'Angular', vite: 'Vite', express: 'Express', fastify: 'Fastify', next: 'Next.js',
    nuxt: 'Nuxt', typescript: 'TypeScript', pinia: 'Pinia', 'vue-router': 'Vue Router', vitest: 'Vitest', '@playwright/test': 'Playwright',
    jest: 'Jest', pg: 'PostgreSQL 驱动', mysql2: 'MySQL 驱动', mongoose: 'MongoDB 驱动', prisma: 'Prisma' };
const ignored = /^(?:node_modules|dist|build|target|coverage|vendor|venv|env|bin|out|tmp|temp|logs?|recordings?|reports?|artifacts?|screenshots?|fixtures?|__fixtures__|__pycache__|archive|archives|backups?|downloads?|uploads?|documents|desktop|library|appdata|home|users|keys?|tokens?|config|configuration|profiles?|personal|private|secrets?|credentials?|snapshots?|evidence|data|databases?|certs?)$/iu;
const privateName = /(?:secret|credential|passwd|password|access[-_]?key|api[-_]?key|private[-_]?key|(?:^|[-_.])(?:token|cert|personal|private|prod|local|vault|cookie|session)(?:[-_.]|$))/iu;
const nameOk = (s) => !s.startsWith('.') && !ignored.test(s) && !privateName.test(s) && /^[\p{L}\p{N}_@ -][\p{L}\p{N}._@ -]{0,95}$/u.test(s) && !s.endsWith(' ');
const docName = /^(?:README(?:\.[A-Za-z-]+)?\.md|AGENTS\.md|spec\.md|proposal\.md|openapi\.(?:json|ya?ml)|swagger\.(?:json|ya?ml)|Jenkinsfile)$/iu;
const codeName = /\.(?:vue|tsx?|jsx?|py|java)$/iu;
const manifestName = /^(?:package\.json|pom\.xml|pyproject\.toml|requirements\.txt|pnpm-workspace\.yaml)$/u;
const lockNames = { 'package-lock.json': 'npm', 'yarn.lock': 'Yarn', 'pnpm-lock.yaml': 'pnpm', 'bun.lock': 'Bun', 'poetry.lock': 'Poetry', 'uv.lock': 'uv' };
const simplePath = (s) => s === '/' || s.startsWith('/') && s.length <= 128 && !privateName.test(s) &&
    s.slice(1).replace(/\/$/u, '').split('/').every(x => /^[A-Za-z][A-Za-z0-9_:-]{0,39}$/u.test(x)) && s.split('/').length <= 10;
const obj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const keyLine = (text, key) => Math.max(1, text.slice(0, Math.max(0, text.indexOf(JSON.stringify(key)))).split('\n').length);
const safeText = (buf) => new TextDecoder('utf-8', { fatal: true }).decode(buf);
/** 仅读取稳定的普通单链接文件，不跟随路径中的任何符号链接；对被并发替换的文件拒绝产出。 */
function bytes(path, max) {
    if (realpathSync.native(path) !== path)
        throw Error('不支持符号链接');
    const before = lstatSync(path, { bigint: true });
    if (!before.isFile() || before.nlink !== 1n || before.size > BigInt(max))
        throw Error('不是可读取的限额内普通文件');
    const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const st = fstatSync(fd, { bigint: true });
        if (st.dev !== before.dev || st.ino !== before.ino || st.ctimeNs !== before.ctimeNs)
            throw Error('文件变化');
        const out = Buffer.alloc(Number(st.size) + 1);
        let n = 0;
        while (n < out.length) {
            const cnt = readSync(fd, out, n, out.length - n, null);
            if (!cnt)
                break;
            n += cnt;
        }
        const after = fstatSync(fd, { bigint: true });
        if (n !== Number(st.size) || st.ctimeNs !== after.ctimeNs || realpathSync.native(path) !== path)
            throw Error('文件变化');
        return out.subarray(0, n);
    }
    finally {
        closeSync(fd);
    }
}
/** 不读取远程地址、日志、工作树外 gitdir 或 Git 配置。未解析 packed-refs 时保持未知。 */
function revision(root) {
    try {
        const git = join(root, '.git');
        if (realpathSync.native(git) !== git || !lstatSync(git).isDirectory())
            return null;
        const head = safeText(bytes(join(git, 'HEAD'), 256)).trim();
        const ref = /^ref: (refs\/heads\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*)$/u.exec(head)?.[1];
        const sha = ref ? safeText(bytes(join(git, ref), 128)).trim() : head;
        return /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/u.test(sha) ? sha : null;
    }
    catch {
        return null;
    }
}
/** 只解析保守的排除模式；复杂 ignore 规则不猜测，停止对应子树。否定规则不重新纳入。 */
function localIgnore(root, dir, readControl) {
    const p = join(root, dir, '.gitignore');
    try {
        lstatSync(p);
    }
    catch (e) {
        if (e.code === 'ENOENT')
            return [];
        throw e;
    }
    const all = safeText(readControl(p)).split(/\r?\n/u);
    if (all.length > 512)
        throw Error('忽略规则超限');
    return all.flatMap(raw => {
        const value = raw.trim();
        if (!value || value.startsWith('#') || value.startsWith('!'))
            return [];
        if (value.length > 180 || !/^[\p{L}\p{N}._@ /*-]+$/u.test(value))
            throw Error('复杂忽略规则');
        const path = value.replace(/^\//u, '').replace(/\/$/u, '');
        if (!path)
            return [() => true];
        const pieces = path.split('/');
        if (pieces.some(x => !x || x === '..'))
            throw Error('不支持的忽略路径');
        // 双星采取更保守的后缀屏蔽；普通星号不使用回溯正则。
        const anchored = value.startsWith('/') || pieces.length > 1;
        const glob = (pattern, candidate) => {
            let i = 0, j = 0, star = -1, mark = -1;
            while (j < candidate.length) {
                if (i < pattern.length && pattern[i] === candidate[j]) {
                    i++;
                    j++;
                }
                else if (pattern[i] === '*') {
                    star = i++;
                    mark = j;
                }
                else if (star >= 0) {
                    i = star + 1;
                    j = ++mark;
                }
                else
                    return false;
            }
            while (pattern[i] === '*')
                i++;
            return i === pattern.length;
        };
        return [(rel) => {
                const sub = (dir ? rel.slice(dir.length + 1) : rel).split('/');
                if (pieces.some(x => x.includes('**')))
                    return sub.some(x => glob(pieces.at(-1), x)) || pieces.at(-1) === '**';
                return anchored ? pieces.length <= sub.length && pieces.every((x, i) => glob(x, sub[i])) : sub.some(x => glob(path, x));
            }];
    });
}
function extract(path, text, add) {
    const base = basename(path);
    if (base === 'package.json') {
        const data = JSON.parse(text);
        if (!obj(data))
            throw Error('清单无效');
        add('runtime', 'Node.js', 1);
        if (typeof data.name === 'string' && /^(@[\w-]+\/)?[\w-]{1,80}$/u.test(data.name) && !privateName.test(data.name))
            add('package', data.name, keyLine(text, 'name'));
        if (typeof data.version === 'string' && /^\d{1,5}\.\d{1,5}\.\d{1,5}(?:-[a-z0-9.-]{1,24})?$/iu.test(data.version))
            add('version', data.version, keyLine(text, 'version'));
        if (Array.isArray(data.workspaces) || obj(data.workspaces) && Array.isArray(data.workspaces.packages))
            add('workspace', 'npm-workspaces', keyLine(text, 'workspaces'));
        for (const group of ['dependencies', 'devDependencies', 'peerDependencies']) {
            const deps = data[group];
            if (!obj(deps))
                continue;
            for (const [id, label] of Object.entries(known))
                if (Object.hasOwn(deps, id))
                    add('stack', id === 'vue' && typeof deps[id] === 'string' && /^[~^]?3(?:\.|$)/u.test(deps[id]) ? 'Vue 3' : label, keyLine(text, id));
        }
        if (obj(data.scripts))
            for (const id of ['start', 'dev', 'build', 'test', 'lint'])
                if (Object.hasOwn(data.scripts, id))
                    add('script-name', id, keyLine(text, 'scripts'));
        return;
    }
    if (base === 'pnpm-workspace.yaml') {
        add('workspace', 'pnpm-workspaces', 1);
        return;
    }
    if (base === 'pom.xml')
        add('runtime', 'Java / Maven', 1);
    if (base === 'pyproject.toml' || base === 'requirements.txt')
        add('runtime', 'Python', 1);
    if (base === 'AGENTS.md' || base === 'README.md' || base === 'spec.md' || base === 'proposal.md') {
        add('document', base, 1);
        return;
    }
    if (base.toLowerCase().startsWith('openapi.') || base.toLowerCase().startsWith('swagger.')) {
        add('api-contract', '接口契约候选', 1);
        return;
    }
    if (base === 'Jenkinsfile') {
        add('pipeline', 'Jenkins', 1);
        return;
    }
    if (/(?:^|\/)(?:tests?|__tests__)\//u.test(path) || /\.(?:spec|test)\.[a-z]+$/u.test(base))
        add('test', '已有测试文件', 1);
    if (/^(?:main|app|index)\.(?:tsx?|jsx?|py|java)$/iu.test(base))
        add('entry', '应用入口候选', 1);
    if (base.endsWith('.vue'))
        add('component', 'Vue 组件', 1);
    const defs = [['spring-boot', 'Spring Boot'], ['fastapi', 'FastAPI'], ['django', 'Django'], ['flask', 'Flask'], ['sqlalchemy', 'SQLAlchemy']];
    const lines = text.split(/\r?\n/u);
    for (const [i, line] of lines.entries()) {
        if (line.length > 2048 || /^\s*(?:#|\/\/|\/\*|\*)/u.test(line))
            continue;
        if (manifestName.test(base))
            for (const [key, value] of defs)
                if (line.toLowerCase().includes(key))
                    add('stack', value, i + 1);
        if (!codeName.test(base))
            continue;
        for (const [kind, re] of [
            ['route', /\bpath\s*[:=]\s*['"](\/[^'"]{0,128})['"]/gu],
            ['api', /\b(?:app|router)\.(?:get|post|put|patch|delete)\s*\(\s*['"](\/[^'"]{0,128})['"]/giu],
            ['api', /@(?:Get|Post|Put|Patch|Delete|Request)Mapping\s*\(\s*"(\/[^"]{0,128})"/gu],
        ]) {
            for (const match of line.matchAll(re))
                if (match[1] && simplePath(match[1]))
                    add(kind, match[1], i + 1);
        }
    }
}
export function indexExplorerProject(root) {
    const dir = resolve(root);
    if (realpathSync.native(dir) !== dir || !lstatSync(dir).isDirectory() || dirname(dir) === dir || dir === homedir())
        throw Error('需要明确的非系统项目目录');
    const files = [], facts = [], warnings = new Set(), seenFacts = new Set();
    let visited = 0, total = 0, controls = 0;
    function walk(rel, depth, inherited) {
        if (depth > limits.depth) {
            warnings.add('depth-limit');
            return;
        }
        if (visited >= limits.entries || files.length >= limits.files || total >= limits.totalBytes) {
            warnings.add('index-budget');
            return;
        }
        const full = join(dir, rel);
        if (realpathSync.native(full) !== full || !lstatSync(full).isDirectory()) {
            warnings.add('unsafe-directory');
            return;
        }
        let ignores;
        try {
            ignores = [...inherited, ...localIgnore(dir, rel, p => {
                    if (++controls > 128 || total >= limits.totalBytes)
                        throw Error('忽略配置预算已耗尽');
                    const data = bytes(p, Math.min(16384, limits.totalBytes - total));
                    total += data.length;
                    return data;
                })];
        }
        catch {
            warnings.add('ignore-unreadable-or-unsupported');
            return;
        }
        const entries = [];
        const handle = opendirSync(full);
        try {
            for (let de = handle.readSync(); de; de = handle.readSync()) {
                if (++visited > limits.entries) {
                    warnings.add('entry-limit');
                    return;
                }
                if (!nameOk(de.name) || de.isSymbolicLink())
                    continue;
                entries.push(de.name);
            }
        }
        finally {
            handle.closeSync();
        }
        for (const name of entries.sort()) {
            const path = rel ? rel + '/' + name : name;
            if (ignores.some(check => check(path)))
                continue;
            const dest = join(dir, path);
            if (files.length >= limits.files || total >= limits.totalBytes) {
                warnings.add('index-budget');
                return;
            }
            try {
                const stat = lstatSync(dest);
                if (stat.isDirectory()) {
                    walk(path, depth + 1, ignores);
                    continue;
                }
                if (!stat.isFile() || stat.nlink !== 1)
                    continue;
                const lock = lockNames[name];
                if (!manifestName.test(name) && !docName.test(name) && !codeName.test(name) && !Object.hasOwn(lockNames, name))
                    continue;
                // 构建脚本、锁文件和文档不解释指令或正文，输出仅为固定标识与版本摘要。
                const remaining = Math.min(limits.perFileBytes, limits.totalBytes - total);
                if (stat.size > remaining) {
                    warnings.add('file-byte-limit');
                    continue;
                }
                const buf = bytes(dest, remaining);
                total += buf.length;
                if (buf.includes(0)) {
                    warnings.add('binary-skipped');
                    continue;
                }
                const text = safeText(buf);
                files.push({ path, digest: hash(buf) });
                const add = (kind, value, line) => {
                    if (facts.length >= limits.facts) {
                        warnings.add('fact-limit');
                        return;
                    }
                    const id = [path, kind, value, line].join('|');
                    if (seenFacts.has(id))
                        return;
                    seenFacts.add(id);
                    facts.push({ kind, value, path, line });
                };
                if (Object.hasOwn(lockNames, name) && typeof lock === 'string')
                    add('manager', lock, 1);
                else
                    extract(path, text, add);
            }
            catch {
                warnings.add('unreadable-or-unsupported');
            }
        }
    }
    walk('', 0, []);
    const commit = revision(dir);
    if (!commit)
        warnings.add('git-revision-unknown');
    if (!facts.some(f => f.kind === 'stack'))
        warnings.add('framework-unknown');
    warnings.add('仅限所选目录的静态线索；未观测运行行为，未确认业务预期。');
    const mode = facts.some(f => f.kind === 'workspace') ? 'monorepo' : 'source';
    const index = { version: 1, commit, mode, files, facts, limitations: [...warnings].sort(), budget: { entries: Math.min(visited, limits.entries), files: files.length, bytes: total, limits } };
    return { ...index, indexDigest: hash(canonicalJson(index)) };
}
export function diffExplorerIndexes(previous, next) {
    const prev = new Map(previous.files.map(x => [x.path, x.digest])), now = new Map(next.files.map(x => [x.path, x.digest]));
    return { added: [...now.keys()].filter(k => !prev.has(k)).sort(), changed: [...now].filter(([k, v]) => prev.has(k) && v !== prev.get(k)).map(([k]) => k).sort(),
        removed: [...prev.keys()].filter(k => !now.has(k)).sort(), previousDigest: previous.indexDigest, nextDigest: next.indexDigest };
}
