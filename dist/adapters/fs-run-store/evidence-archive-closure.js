import { createHash } from 'node:crypto';
import { lstatSync, opendirSync, realpathSync, readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { contentDigest, indexAssets } from '../../core/assets/index.js';
import { parseAssetBytes } from '../../core/assets/parse.js';
import { archiveFingerprint, SCENARIO_BINDING_PATH, TABLE_BINDING_PATH } from '../../core/evidence-archive/index.js';
import { assess } from '../../core/assessment/model.js';
import { scanAssetPath } from '../fs-asset-source/index.js';
const no = (s) => { throw new Error(s); };
const sha = (b) => 'sha256:' + createHash('sha256').update(b).digest('hex');
/** 单所有者、无并发写的合成 POSIX 副本；不定位真实历史目录，不读取其他根，不写入。 */
export function rehearseFormalClosure(root, expected) {
    if (!process.getuid || realpathSync(root) !== root)
        no('根目录不受支持');
    const marks = new Map(), files = new Set(), dirs = new Set();
    let total = 0;
    function walk(p) {
        const abs = join(root, p), s = lstatSync(abs, { bigint: true });
        if (marks.size >= 512 || p.length > 240 || s.uid !== BigInt(process.getuid()))
            no('范围或所有者不受支持');
        marks.set(p, [s.ino, s.dev, s.size, s.ctimeNs].join(':'));
        if (s.isDirectory()) {
            if ((s.mode & 63n) !== 0n || (p && !/^(?:snapshot|executions|evidence|artifacts(?:\/[A-Za-z0-9_-]+){0,2})$/.test(p)))
                no('未知目录或权限');
            dirs.add(p);
            const d = opendirSync(abs);
            try {
                for (let e = d.readSync(); e; e = d.readSync())
                    walk(p ? p + '/' + e.name : e.name);
            }
            finally {
                d.closeSync();
            }
        }
        else {
            if (!s.isFile() || s.nlink !== 1n || s.size > 32n * 1024n ** 2n || files.size >= 256 ||
                ((p === SCENARIO_BINDING_PATH || p === TABLE_BINDING_PATH) ? s.size > 2048n : !/^(?:run-[a-z0-9]+\.json|snapshot\/[A-Za-z0-9_-]+@[0-9]+\.(?:json|ya?ml)|executions\/exe-[a-z0-9]+\.json|evidence\/ev-[a-z0-9]+\.json|artifacts\/(?:[A-Za-z0-9_-]+\/){1,2}[A-Za-z0-9_-][A-Za-z0-9._-]*)$/.test(p)))
                no('未知文件、链接或超限');
            total += Number(s.size);
            if (total > 128 * 1024 ** 2)
                no('合计超限');
            files.add(p);
        }
    }
    walk('');
    const scan = scanAssetPath(root), model = assess(scan);
    if (!model.valid)
        no('运行校验不通过');
    const { documents } = indexAssets(scan);
    const run = documents.find(d => d.document.kind === 'TestRun')?.document;
    if (!run || run.kind !== 'TestRun' || run.state !== 'completed' || run.purpose !== 'formal' || !run.finishedAt)
        throw new Error('不是已结束的正式运行');
    const pins = new Set([...run.plan.map(x => x.testCase), ...(run.baseline?.acceptanceCriteria ?? []), ...(run.baseline?.requirements ?? []),
        ...(run.baseline?.qualityGatePolicy ? [run.baseline.qualityGatePolicy] : [])].map(p => p.id + '@' + p.version));
    const slots = new Set(run.plan.flatMap(p => p.configurations.map(c => p.testCase.id + ':' + c)));
    const inventory = new Map();
    for (const e of scan.entries)
        inventory.set(e.path, { size: e.bytes.length, digest: sha(e.bytes) });
    const scenario = run.labels?.includes('declarative-web-scenario') === true;
    const web = run.execution?.declarativeWeb, anchor = web?.scenarioBinding;
    if (scenario !== !!anchor || scenario !== files.has(SCENARIO_BINDING_PATH))
        no('旁车、原生锚点和正式场景标签不一致');
    const table = run.labels?.includes('supervised-table-core') === true;
    const scripts = run.execution?.scripts ?? [];
    const tablePins = scripts.filter(s => s.path === TABLE_BINDING_PATH);
    const tablePin = tablePins[0];
    if (table !== files.has(TABLE_BINDING_PATH) || tablePins.length !== Number(table) ||
        (table && (scenario || web || run.execution?.engine.name !== 'playwright-core' ||
            scripts.map(s => s.path).sort().join(',') !== 'table-core-binding.txt,table-core-config.json,table-core-plan.json')))
        no('表格旁车、执行入口或原生锚点不一致');
    if (tablePin) {
        const raw = readFileSync(join(root, TABLE_BINDING_PATH)), digest = sha(raw);
        const parsed = parseAssetBytes(raw, TABLE_BINDING_PATH, 'json');
        if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value))
            throw new Error('表格旁车格式无效');
        const item = parsed.value;
        const hashes = ['executionDigest', 'fixtureDigest', 'runnerDigest', 'evidencePolicyDigest', 'sourceDigest'];
        if (digest !== tablePin.digest || raw.length !== tablePin.size ||
            Object.keys(item).sort().join(',') !== [...hashes, 'runId', 'round', 'version'].sort().join(',') ||
            item.version !== 1 || item.runId !== run.id || typeof item.round !== 'number' || ![1, 2, 3].includes(item.round) ||
            hashes.some(k => typeof item[k] !== 'string' || item[k].length !== 71 || !/^sha256:[a-f0-9]{64}$/.test(item[k])))
            no('表格旁车与本次运行锚点不符');
        inventory.set(TABLE_BINDING_PATH, { digest, size: raw.length });
    }
    if (anchor) {
        const raw = readFileSync(join(root, SCENARIO_BINDING_PATH)), digest = sha(raw);
        const parsed = parseAssetBytes(raw, SCENARIO_BINDING_PATH, 'json');
        const fields = parsed.ok ? parsed.value : undefined;
        if (!fields || typeof fields !== 'object' || Array.isArray(fields))
            throw new Error('旁车格式无效');
        const item = fields;
        const keys = ['executionDigest', 'fixtureDigest', 'runnerDigest', 'evidencePolicyDigest', 'round', 'maxRequests', 'maxPostRequests'];
        if (Object.keys(item).sort().join(',') !== [...keys, 'version', 'runId'].sort().join(',') ||
            item.version !== 2 || item.runId !== run.id || anchor.executionDigest !== web?.executionDigest || digest !== anchor.digest ||
            keys.some(key => item[key] !== anchor[key]) ||
            [anchor.executionDigest, anchor.fixtureDigest, anchor.runnerDigest, anchor.evidencePolicyDigest].some(h => !/^sha256:[a-f0-9]{64}$/.test(h)) ||
            ![anchor.round, anchor.maxRequests, anchor.maxPostRequests].every(Number.isSafeInteger) ||
            anchor.round < 1 || anchor.round > 4 || anchor.maxRequests < 1 || anchor.maxRequests > 32 ||
            anchor.maxPostRequests < 0 || anchor.maxPostRequests > Math.min(12, anchor.maxRequests))
            no('旁车与本次运行锚点不符');
        inventory.set(SCENARIO_BINDING_PATH, { digest, size: raw.length });
    }
    for (const { document: d, file } of documents) {
        if (d.kind === 'TestRun') {
            if (file !== run.id + '.json')
                no('运行清单位置不符');
        }
        else if (d.kind === 'ExecutionRecord') {
            if (file !== 'executions/' + d.id + '.json' || d.run.id !== run.id || !slots.delete(d.testCase.id + ':' + d.configuration))
                no('执行归属不唯一');
        }
        else if (d.kind === 'Evidence') {
            if (file !== 'evidence/' + d.id + '.json' || d.run.id !== run.id || !d.execution || !d.location.path.startsWith('artifacts/' + d.execution.id + '/') ||
                inventory.has(d.location.path) || !files.has(d.location.path))
                no('附件缺失、共享或归属错误');
            // assess/indexAssets 已逐件实读核验，以下为相同静态快照的实测等价值。
            inventory.set(d.location.path, { size: d.size, digest: d.digest });
        }
        else if ('version' in d) {
            const key = d.id + '@' + d.version;
            if (file !== 'snapshot/' + key + extname(file) || !pins.delete(key))
                no('未知或重复快照');
        }
        else
            no('未知资产用途');
    }
    if (pins.size || slots.size || files.size !== inventory.size || [...files].some(p => !inventory.has(p)))
        no('引用闭包不完整');
    const usedDirs = new Set(['']);
    for (const p of files)
        for (let i = p.indexOf('/'); i >= 0; i = p.indexOf('/', i + 1))
            usedDirs.add(p.slice(0, i));
    if ([...dirs].some(d => !usedDirs.has(d)))
        no('存在未使用的目录');
    for (const [p, stamp] of marks) {
        const s = lstatSync(join(root, p), { bigint: true });
        if ([s.ino, s.dev, s.size, s.ctimeNs].join(':') !== stamp)
            no('预演期间副本漂移');
    }
    const entries = [...inventory.keys()].sort().map(path => ({ path, ...inventory.get(path) }));
    const closureDigest = contentDigest({ runId: run.id, entries });
    if (expected !== undefined && expected !== closureDigest)
        no('与独立预演指纹不符');
    const manifest = Buffer.from(JSON.stringify({ version: 2, ...((anchor || tablePin) ? { bindingDigest: (anchor ?? tablePin).digest } : {}), runId: run.id, sourceDigest: inventory.get(run.id + '.json').digest, entries }));
    return { runId: run.id, entries, closureDigest, copyReady: true, manifest, fingerprint: archiveFingerprint(manifest) };
}
