import { createHash } from 'node:crypto';
import { constants, closeSync, fstatSync, lstatSync, openSync, readSync, realpathSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';
import { canonicalJson } from '../../core/assets/digest.js';
import { compileStaticStyleTask } from '../../core/ui-reference/static-style-task.js';
import { compileStaticUiContent } from '../../core/ui-reference/static-content.js';
const deny = () => { throw Error('static-reference-bundle-rejected'); };
const hash = (v) => 'sha256:' + createHash('sha256').update(v).digest('hex');
const object = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) ? v : deny();
const exact = (o, ks) => Object.keys(o).sort().join(',') === ks;
const size = (v, max) => Number.isSafeInteger(v) && Number(v) > 0 && Number(v) <= max;
const kinds = { html: 'html', css: 'css', png: 'png', woff2: 'woff2', jpeg: 'jpeg', svg: 'svg' };
function privateParents(root, name, uid) {
    let dir = root;
    return name.split('/').slice(0, -1).map(part => {
        dir = join(dir, part);
        const s = lstatSync(dir);
        if (!s.isDirectory() || s.uid !== uid || (s.mode & 0o077) !== 0 || realpathSync.native(dir) !== dir)
            return deny();
        return [s.dev, s.ino, s.ctimeMs];
    });
}
/**
 * 对一个同账户私有目录内独立钉扎的静态原件逐件核验。仅打开清单列出的普通文件，
 * v1 限定平目录；v2 允许至多四层私有、非链接子目录。SVG、字体等只核验原始字节，不解释引用、不把原始 HTML/CSS/字体/图片当作可渲染代码。
 * 不能抵抗同 UID 恶意并发修改；不是任意静态项目加载器或系统文件隔离。
 */
export function inspectStaticReferenceBundle(root, manifestBytes, expectedManifestDigest) {
    if (!Buffer.isBuffer(manifestBytes) || !size(manifestBytes.length, 16384) || hash(manifestBytes) !== expectedManifestDigest ||
        !isAbsolute(root) || realpathSync.native(root) !== root || typeof process.getuid !== 'function')
        return deny();
    const uid = process.getuid();
    const dir = lstatSync(root);
    if (!dir.isDirectory() || dir.uid !== uid || (dir.mode & 0o077) !== 0)
        return deny();
    const raw = new TextDecoder('utf-8', { fatal: true }).decode(manifestBytes);
    const m = object(JSON.parse(raw));
    if (Buffer.from(canonicalJson(m)).compare(manifestBytes) !== 0 || !exact(m, 'entry,files,format,revision') ||
        (m.format !== 'local-static-reference/v1' && m.format !== 'local-static-reference/v2') || typeof m.revision !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9.-]{0,63}$/u.test(m.revision) ||
        !Array.isArray(m.files) || !size(m.files.length, 32))
        return deny();
    const allowedName = m.format === 'local-static-reference/v1' ? /^[a-z][a-z0-9-]{0,47}\.(html|css|png|woff2)$/u :
        /^(?:[a-z][a-z0-9-]{0,31}\/){0,4}[a-z][a-z0-9-]{0,47}\.(html|css|png|jpeg|svg|woff2)$/u;
    const names = new Set();
    let total = 0;
    const files = m.files.map((item) => {
        const f = object(item);
        if (!exact(f, 'digest,kind,name,size') || typeof f.name !== 'string' || !allowedName.test(f.name) ||
            names.has(f.name) || typeof f.kind !== 'string' || !Object.hasOwn(kinds, f.kind) || f.name.split('.').at(-1) !== f.kind ||
            !size(f.size, 1048576) || typeof f.digest !== 'string' || !/^sha256:[0-9a-f]{64}$/u.test(f.digest))
            return deny();
        total += f.size;
        if (total > 4 * 1024 * 1024)
            return deny();
        names.add(f.name);
        return { name: f.name, size: f.size, kind: f.kind, digest: f.digest };
    });
    if (!files.some(f => f.name === m.entry && f.kind === 'html'))
        return deny();
    const sheets = new Map();
    let entryBytes;
    const seen = new Set();
    for (const f of files) {
        const parents = privateParents(root, f.name, uid), filename = join(root, f.name), pre = lstatSync(filename);
        if (!pre.isFile() || pre.uid !== uid || pre.nlink !== 1 || pre.size !== f.size || (pre.mode & 0o022) !== 0)
            return deny();
        const fd = openSync(filename, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
        try {
            const before = fstatSync(fd);
            if (!before.isFile() || before.uid !== uid || before.nlink !== 1 || before.size !== f.size || (before.mode & 0o022) !== 0 ||
                before.dev !== pre.dev || before.ino !== pre.ino || seen.has(before.dev + ':' + before.ino))
                return deny();
            const bytes = Buffer.alloc(f.size);
            let at = 0;
            while (at < bytes.length) {
                const n = readSync(fd, bytes, at, bytes.length - at, at);
                if (n <= 0)
                    return deny();
                at += n;
            }
            const after = fstatSync(fd), pathAfter = lstatSync(filename), dirAfter = lstatSync(root);
            if (after.size !== before.size || after.ctimeMs !== before.ctimeMs || after.mtimeMs !== before.mtimeMs || after.nlink !== 1 ||
                pathAfter.ino !== after.ino || pathAfter.dev !== after.dev || dirAfter.ino !== dir.ino || dirAfter.dev !== dir.dev ||
                realpathSync.native(root) !== root || canonicalJson(privateParents(root, f.name, uid)) !== canonicalJson(parents) || hash(bytes) !== f.digest)
                return deny();
            seen.add(before.dev + ':' + before.ino);
            if (f.kind === 'css' && bytes.length <= 8192)
                sheets.set(f.name, bytes);
            if (f.name === m.entry)
                entryBytes = bytes;
        }
        finally {
            closeSync(fd);
        }
    }
    if (!entryBytes)
        return deny();
    return { revision: m.revision, manifestDigest: expectedManifestDigest, files, totalBytes: total, entry: m.entry,
        // 只有显式受限的无属性、无链接纯文本片段才重新编译；原件字节永不返回给浏览器。
        safeDraft: compilePlainFragment(entryBytes) ?? compileStaticStyleTask(m.entry, entryBytes, sheets), rawRenderingAuthorized: false, evidenceAuthorized: false };
}
function compilePlainFragment(bytes) {
    if (bytes.length > 32768)
        return null;
    let source;
    try {
        source = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
    }
    catch {
        return null;
    }
    const role = { h2: 'heading', button: 'button', p: 'paragraph', nav: 'navigation' };
    const re = /<(h2|button|p|nav)>([^<>&]{1,256})<\/\1>\s*/guy;
    const components = [];
    let end = 0;
    while (end < source.length) {
        const m = re.exec(source);
        if (!m || !m[2]?.trim() || components.length === 64)
            return null;
        components.push({ id: 'ref-' + (components.length + 1), role: role[m[1]], text: m[2] });
        end = re.lastIndex;
    }
    if (!components.length)
        return null;
    return compileStaticUiContent(Buffer.from(JSON.stringify({ format: 'static-ui-content/v1', components })));
}
