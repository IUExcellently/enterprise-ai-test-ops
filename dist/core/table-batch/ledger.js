import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { link, lstat, mkdir, open, readdir, realpath, unlink } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { canonicalJson } from '../assets/digest.js';
import { createTableBatch, finishTableCase, inspectTableBatch, recoverTableBatch, reserveTableCase } from './index.js';
const fail = (code = 'invalid-ledger') => { throw Error(code); };
const hash = (value) => 'sha256:' + createHash('sha256').update('table-ledger:v1\0' + canonicalJson(value)).digest('hex');
const idOk = (s) => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u.test(s);
const keys = (v, fields) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join('|') === [...fields].sort().join('|');
const bindingKeys = ['sourceDigest', 'mappingDigest', 'assetsDigest', 'scriptDigest', 'executorDigest', 'environmentDigest', 'browserDigest', 'authorizationDigest'];
const limit = 2 * 1024 * 1024;
function validateBinding(b) {
    if (!keys(b, ['batchId', ...bindingKeys]) || !idOk(b.batchId) || !bindingKeys.every(k => typeof b[k] === 'string' && /^sha256:[0-9a-f]{64}$/u.test(b[k])))
        fail();
}
function checkProof(p) {
    if (p !== null && (!keys(p, ['runId', 'runDigest', 'evidenceRefs']) || !idOk(p.runId) || typeof p.runDigest !== 'string' || !/^sha256:[0-9a-f]{64}$/u.test(p.runDigest) || !Array.isArray(p.evidenceRefs) || p.evidenceRefs.length > 512 ||
        p.evidenceRefs.some(v => !idOk(v)) || new Set(p.evidenceRefs).size !== p.evidenceRefs.length))
        fail();
}
async function privateDirectory(dir) {
    const stat = await lstat(dir);
    if (!isAbsolute(dir) || resolve(dir) !== dir || await realpath(dir) !== dir || !stat.isDirectory() ||
        !process.getuid || stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0)
        fail('unsafe-ledger-directory');
}
async function syncDir(dir) {
    const fd = await open(dir, constants.O_RDONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW);
    try {
        await fd.sync();
    }
    finally {
        await fd.close();
    }
}
function name(i) { return String(i).padStart(4, '0'); }
/** 同卷、私有目录，先同步临时文件，再排他发布两个目录项。中途断电时宁可阻断，绝不回退重放。 */
async function append(dir, seq, previous, event) {
    const base = { seq, previous, event }, entry = { ...base, digest: hash(base) };
    const bytes = canonicalJson(entry);
    if (Buffer.byteLength(bytes) > limit)
        fail('ledger-limit');
    const tmp = join(dir, '.pending-' + randomUUID());
    const fd = await open(tmp, 'wx', 0o600);
    try {
        try {
            await fd.writeFile(bytes);
            await fd.sync();
        }
        finally {
            await fd.close();
        }
        const slot = join(dir, name(seq));
        await link(tmp, slot + '.entry');
        await link(slot + '.entry', slot + '.witness');
        await syncDir(dir);
    }
    finally {
        await unlink(tmp);
    }
    return entry;
}
async function readEntry(dir, seq) {
    const slot = join(dir, name(seq));
    const fd = await open(slot + '.entry', constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
        const [stat, w] = await Promise.all([fd.stat(), lstat(slot + '.witness')]);
        if (!stat.isFile() || !w.isFile() || stat.ino !== w.ino || stat.dev !== w.dev || stat.size > limit ||
            stat.uid !== process.getuid?.() || (stat.mode & 0o077) !== 0)
            fail('damaged-ledger');
        const raw = await fd.readFile('utf8'), rec = JSON.parse(raw);
        if (!keys(rec, ['seq', 'previous', 'event', 'digest']) || rec.seq !== seq || canonicalJson(rec) !== raw ||
            hash({ seq, previous: rec.previous, event: rec.event }) !== rec.digest)
            fail('damaged-ledger');
        return rec;
    }
    finally {
        await fd.close();
    }
}
function step(p, s, e) {
    if (e.op === 'reserve' && keys(e, ['op', 'id', 'runId']) && (e.runId === null || idOk(e.runId))) {
        const r = reserveTableCase(p, s);
        if (r.id !== null && r.id === e.id)
            return r.checkpoint;
    }
    else if (e.op === 'finish' && keys(e, ['op', 'id', 'outcome', 'proof'])) {
        checkProof(e.proof);
        if ((e.outcome === 'passed' || e.outcome === 'failed') && !e.proof)
            fail('missing-run-reference');
        return finishTableCase(p, s, e.id, e.outcome);
    }
    else if (e.op === 'recover' && keys(e, ['op', 'id']) && s.entries.at(-1)?.id === e.id && s.entries.at(-1)?.outcome === 'running') {
        return recoverTableBatch(p, s);
    }
    return fail('invalid-ledger-transition');
}
function checkRunBinding(history, e) {
    if (e.op === 'finish' && e.proof) {
        const last = history.at(-1)?.event;
        if (last?.op !== 'reserve' || (last.runId !== null && last.runId !== e.proof.runId))
            fail('run-reference-mismatch');
    }
    const run = e.op === 'reserve' ? e.runId : e.op === 'finish' ? e.proof?.runId : null;
    if (e.op !== 'init' && run && history.some(r => (r.event.op === 'reserve' && r.event.id !== e.id && r.event.runId === run) ||
        (r.event.op === 'finish' && r.event.proof?.runId === run)))
        fail('duplicate-run-reference');
}
async function ledger(root, input, reviewed, create) {
    const binding = structuredClone(input), p = structuredClone(reviewed);
    validateBinding(binding);
    if (!keys(p, ['reviewDigest', 'maxCases', 'maxUnits', 'cases']) || !Array.isArray(p.cases) || p.cases.some(c => !keys(c, ['id', 'dependsOn', 'units'])))
        fail();
    const initial = createTableBatch(p), genesis = { op: 'init', binding, plan: p };
    await privateDirectory(root);
    const dir = join(root, binding.batchId);
    if (create) {
        await mkdir(dir, { mode: 0o700 });
        await syncDir(root);
        await append(dir, 0, null, genesis);
    }
    async function read(expectedHead) {
        await privateDirectory(root);
        await privateDirectory(dir);
        const listing = (await readdir(dir)).filter(n => !/^\.pending-[0-9a-f-]{36}$/u.test(n));
        if (!listing.length || listing.length % 2 !== 0 || listing.length > 2 * (1 + 2 * p.cases.length))
            fail('incomplete-ledger');
        const history = [];
        let checkpoint = structuredClone(initial);
        for (let i = 0; i < listing.length / 2; i++) {
            if (!listing.includes(name(i) + '.entry') || !listing.includes(name(i) + '.witness'))
                fail('incomplete-ledger');
            const entry = await readEntry(dir, i);
            if (entry.previous !== (history.at(-1)?.digest ?? null))
                fail('damaged-ledger');
            if (!i) {
                if (canonicalJson(entry.event) !== canonicalJson(genesis))
                    fail('ledger-binding-changed');
            }
            else {
                checkRunBinding(history, entry.event);
                checkpoint = step(p, checkpoint, entry.event);
            }
            history.push(entry);
        }
        // 即使前一进程在发布后、同步前退出，也不能在此同步完成前消费这次读取。
        await syncDir(dir);
        const ids = new Set(checkpoint.entries.map(v => v.id));
        const consumedUnits = p.cases.reduce((n, v) => n + (ids.has(v.id) ? v.units : 0), 0);
        const rows = inspectTableBatch(p, checkpoint);
        const terminal = checkpoint.entries.at(-1)?.outcome;
        const reason = terminal === 'running' || terminal === 'indeterminate' || terminal === 'safety-stop' ? terminal : null;
        if (expectedHead !== undefined && expectedHead !== history.at(-1).digest)
            fail('stale-ledger-head');
        return { head: history.at(-1).digest, checkpoint, history, rows,
            budget: { consumedCases: ids.size, remainingCases: p.maxCases - ids.size, consumedUnits, remainingUnits: p.maxUnits - consumedUnits },
            recovery: reason === 'running' ? 'reconcile-in-flight' : reason === 'indeterminate' || reason === 'safety-stop' ? 'manual-review' : 'recheck-authority',
            interruption: reason };
    }
    await read();
    async function current(head) { const s = await read(); if (s.head !== head)
        fail('stale-ledger-head'); return s; }
    return { read,
        async reserve(head, runId) {
            const s = await current(head), r = reserveTableCase(p, s.checkpoint);
            if (!r.id)
                return { ...s, id: null };
            const event = { op: 'reserve', id: r.id, runId: runId ?? null };
            step(p, s.checkpoint, event);
            checkRunBinding(s.history, event);
            await append(dir, s.history.length, s.head, event);
            const next = await read();
            if (next.history.length !== s.history.length + 1)
                fail('ledger-advanced');
            return { ...next, id: r.id };
        },
        async finish(head, id, outcome, proof = null) {
            const s = await read(), e = { op: 'finish', id, outcome, proof: structuredClone(proof) };
            if (s.head !== head) {
                const last = s.history.at(-1);
                if (last.previous === head && canonicalJson(last.event) === canonicalJson(e))
                    return s;
                return fail('stale-ledger-head');
            }
            step(p, s.checkpoint, e);
            checkRunBinding(s.history, e);
            await append(dir, s.history.length, s.head, e);
            return read();
        },
        async recover(head) {
            const s = await read(), previous = s.history.at(-1);
            if (s.head !== head) {
                if (previous.previous === head && previous.event.op === 'recover')
                    return s;
                return fail('stale-ledger-head');
            }
            const last = s.checkpoint.entries.at(-1);
            if (last?.outcome !== 'running')
                return s;
            await append(dir, s.history.length, s.head, { op: 'recover', id: last.id });
            return read();
        },
    };
}
/** 只用于创建从未登记过的新批次；目录已存在时拒绝覆盖。 */
export const createTableLedger = (root, b, p) => ledger(root, b, p, true);
/** 打开只核对，不创建、不恢复权限、不派发、不重放。恢复在途操作只能变为不确定。 */
export const openTableLedger = (root, b, p) => ledger(root, b, p, false);
