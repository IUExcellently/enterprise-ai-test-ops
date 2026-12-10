import { createHash } from 'node:crypto';
import { constants as c, closeSync, fstatSync, lstatSync, mkdirSync, openSync, opendirSync, readSync, realpathSync, statfsSync, writeSync } from 'node:fs';
import { dirname, isAbsolute, join, normalize, sep } from 'node:path';
import { archiveFingerprint } from '../../core/evidence-archive/index.js';
import { rehearseFormalClosure } from './evidence-archive-closure.js';
const fail = (s) => { throw new Error(s); };
function dir(path) {
    const s = lstatSync(path);
    if (!s.isDirectory() || s.uid !== process.getuid?.() || (s.mode & 0o077) !== 0)
        fail('需要单所有者私有目录');
}
function absolute(path) {
    if (!isAbsolute(path) || normalize(path) !== path || path.endsWith(sep))
        fail('需要规范绝对路径');
}
function group(source, destination) {
    if (!process.getuid || !c.O_NOFOLLOW || process.platform === 'win32')
        fail('不支持的平台');
    absolute(source);
    absolute(destination);
    const parent = dirname(destination);
    if (realpathSync(source) !== source || realpathSync(parent) !== parent)
        fail('根路径包含链接或别名');
    dir(source);
    dir(parent);
    if (source === destination || destination.startsWith(source + sep) || source.startsWith(destination + sep))
        fail('根目录重叠');
}
function contents(path, allowed) {
    const d = opendirSync(path), remaining = new Set(allowed);
    try {
        for (let e = d.readSync(); e; e = d.readSync())
            if (!remaining.delete(e.name))
                fail('发现未声明条目');
    }
    finally {
        d.closeSync();
    }
    if (remaining.size)
        fail('缺少声明条目');
}
const meta = (p) => lstatSync(p, { bigint: true });
function regular(s) {
    if (!s.isFile() || s.nlink !== 1n || s.uid !== BigInt(process.getuid()))
        fail('非所有者普通单链接文件');
}
function same(a, b) {
    if (a.ino !== b.ino || a.dev !== b.dev || a.ctimeNs !== b.ctimeNs || a.size !== b.size)
        fail('读取期间文件变化');
}
function read(p, cap, sink, time) {
    const before = meta(p);
    regular(before);
    if (before.size > BigInt(cap))
        fail('文件超出限额');
    const fd = openSync(p, c.O_RDONLY | c.O_NONBLOCK | c.O_NOFOLLOW);
    try {
        same(before, fstatSync(fd, { bigint: true }));
        const buf = Buffer.allocUnsafe(65536);
        let n = 0;
        while (true) {
            time();
            const got = readSync(fd, buf, 0, Math.min(buf.length, cap - n + 1), null);
            if (!got)
                break;
            n += got;
            if (n > cap)
                fail('读取超限');
            sink(buf.subarray(0, got));
        }
        same(before, fstatSync(fd, { bigint: true }));
        same(before, meta(p));
        if (BigInt(n) !== before.size)
            fail('读取长度变化');
        return n;
    }
    finally {
        closeSync(fd);
    }
}
function put(path, produce) {
    const fd = openSync(path, 'wx', 0o600);
    try {
        produce(buf => { if (writeSync(fd, buf) !== buf.length)
            fail('写入不完整'); });
    }
    finally {
        closeSync(fd);
    }
}
/** 仅面向受控 POSIX 临时夹具：调用方保证目录由同一所有者独占且无并发修改，不是安全沙箱。
 * 恢复也输出带完成标记的新容器，data 下是恢复文件；v2 在完成标记前复验业务闭包，不改变正式报告。
 */
export function copySyntheticArchive(mode, source, destination, manifest, expected) {
    group(source, destination);
    if (manifest.length > 131072)
        fail('清单超限');
    const bytes = Buffer.from(manifest);
    if (archiveFingerprint(bytes) !== expected)
        fail('独立指纹不匹配');
    const spec = JSON.parse(bytes.toString('utf8'));
    if (!spec.entries.some(e => e.path === (spec.version === 2 ? spec.runId + '.json' : 'run.json') && e.digest === spec.sourceDigest))
        fail('源运行记录未绑定');
    const start = performance.now(), time = () => { if (performance.now() - start > 30000)
        fail('复制超时'); };
    const dirs = new Map([['', new Set()]]);
    for (const e of spec.entries) {
        let parent = '';
        const parts = e.path.split('/');
        for (const [i, part] of parts.entries()) {
            dirs.get(parent).add(part);
            parent = parent ? parent + '/' + part : part;
            if (i < parts.length - 1 && !dirs.has(parent))
                dirs.set(parent, new Set());
        }
    }
    function verify(root, target) {
        for (const [rel, names] of dirs) {
            time();
            dir(join(root, rel));
            contents(join(root, rel), names);
        }
        if (target)
            for (const rel of dirs.keys()) {
                time();
                mkdirSync(join(target, rel), { mode: 0o700 });
            }
        for (const e of spec.entries) {
            const transfer = (sink) => {
                const hash = createHash('sha256');
                const n = read(join(root, e.path), e.size, chunk => { hash.update(chunk); sink?.(chunk); }, time);
                if (n !== e.size || 'sha256:' + hash.digest('hex') !== e.digest)
                    fail('文件与清单不符');
            };
            if (target)
                put(join(target, e.path), transfer);
            else
                transfer();
        }
    }
    const wrapper = (root) => {
        contents(root, new Set(['manifest.json', 'data', 'COMPLETE']));
        for (const [name, max] of [['manifest.json', 131072], ['COMPLETE', 71]]) {
            const parts = [];
            read(join(root, name), max, b => parts.push(Buffer.from(b)), time);
            const data = Buffer.concat(parts);
            if (name === 'COMPLETE' ? !data.equals(Buffer.from(expected)) : archiveFingerprint(data) !== expected)
                fail('归档头与独立指纹不符');
        }
    };
    if (mode !== 'archive' && mode !== 'restore')
        fail('未知操作');
    if (mode === 'restore')
        wrapper(source);
    const input = mode === 'archive' ? source : join(source, 'data');
    const formal = (root) => {
        if (spec.version === 2 && rehearseFormalClosure(root).fingerprint !== expected)
            fail('正式运行闭包与独立指纹不符');
    };
    verify(input);
    formal(input);
    const fs = statfsSync(dirname(destination), { bigint: true });
    const required = BigInt(spec.entries.reduce((n, e) => n + e.size, bytes.length)) +
        (fs.bsize > 4096n ? fs.bsize : 4096n) * BigInt(dirs.size + spec.entries.length + 5) + 1048576n;
    if (fs.bsize <= 0n || fs.bavail * fs.bsize < required)
        fail('可用空间不足或不可验证');
    // 独占保留最终目录；未完成时保留残片，不删除历史、不覆盖目标。
    mkdirSync(destination, { mode: 0o700 });
    verify(input, join(destination, 'data'));
    put(join(destination, 'manifest.json'), sink => sink(bytes));
    verify(input);
    verify(join(destination, 'data'));
    if (mode === 'restore')
        wrapper(source);
    formal(join(destination, 'data'));
    time();
    put(join(destination, 'COMPLETE'), sink => sink(Buffer.from(expected)));
}
