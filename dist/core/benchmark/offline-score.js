import { createHash } from 'node:crypto';
function record(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value))
        throw Error('评测对象无效');
    return value;
}
function fields(value, keys) {
    const obj = record(value);
    if (Object.keys(obj).length !== keys.length || !keys.every(k => Object.hasOwn(obj, k)))
        throw Error('评测字段不匹配');
    return obj;
}
function id(v) {
    if (typeof v !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,95}$/.test(v))
        throw Error('无效评测标识');
    return v;
}
function list(v) {
    if (!Array.isArray(v) || v.length > 4096)
        throw Error('评测清单无效');
    return v;
}
function sha(v) { return createHash('sha256').update(v).digest('hex'); }
function ratio(numerator, denominator, unknown) {
    return { numerator, denominator, unknown, value: denominator ? numerator / denominator : null };
}
// 私有评分方使用随机盐冻结答案；公开任务只有承诺，不携带答案或路径。
export function commitBenchmarkOracle(value) {
    const o = fields(value, ['schemaVersion', 'taskId', 'salt', 'answers']);
    if (o.schemaVersion !== 1 || typeof o.salt !== 'string' || !/^[a-f0-9]{64}$/.test(o.salt))
        throw Error('答案版本或盐无效');
    const answers = list(o.answers).map(v => {
        const a = fields(v, ['itemId', 'expected']);
        if (a.expected !== 'defect' && a.expected !== 'normal')
            throw Error('标准答案无效');
        return [id(a.itemId), a.expected];
    });
    return sha(JSON.stringify([1, id(o.taskId), o.salt, answers]));
}
// 只消费冻结数据，不执行候选内容、不读取文件、不代表正式测试或真实模型成绩。
export function scoreOfflineBenchmark(task, candidate, oracle) {
    const t = fields(task, ['schemaVersion', 'taskId', 'itemIds', 'oracleCommitment']);
    const c = fields(candidate, ['schemaVersion', 'taskId', 'observations']);
    const o = record(oracle);
    if (t.schemaVersion !== 1 || c.schemaVersion !== 1 || id(t.taskId) !== id(c.taskId) ||
        t.taskId !== o.taskId || commitBenchmarkOracle(o) !== t.oracleCommitment)
        throw Error('任务或答案承诺不匹配');
    const items = list(t.itemIds).map(id);
    const allowed = new Set(items);
    if (!items.length || items.length !== allowed.size)
        throw Error('评测分母为空或重复');
    const parseMap = (v, key, values) => {
        const result = new Map();
        for (const row of list(v)) {
            const entry = fields(row, ['itemId', key]);
            const item = id(entry.itemId);
            const value = entry[key];
            if (!allowed.has(item) || result.has(item) || typeof value !== 'string' || !values.includes(value))
                throw Error('未知、重复或无效的评测项');
            result.set(item, value);
        }
        return result;
    };
    const answers = parseMap(o.answers, 'expected', ['normal', 'defect']);
    if (answers.size !== items.length)
        throw Error('标准答案分母不完整');
    const observations = parseMap(c.observations, 'outcome', ['normal', 'defect', 'unknown', 'not-run']);
    let tp = 0, fp = 0, tn = 0, fn = 0, unknown = 0, notRun = 0, unknownPositive = 0, unknownNegative = 0;
    for (const item of items) {
        const expected = answers.get(item);
        const observed = observations.get(item) ?? 'not-run';
        if (observed === 'unknown' || observed === 'not-run') {
            if (observed === 'unknown')
                unknown++;
            else
                notRun++;
            if (expected === 'defect')
                unknownPositive++;
            else
                unknownNegative++;
        }
        else if (expected === 'defect') {
            if (observed === 'defect')
                tp++;
            else
                fn++;
        }
        else {
            if (observed === 'defect')
                fp++;
            else
                tn++;
        }
    }
    const pending = unknown + notRun;
    return { schemaVersion: 1, level: 'deterministic-offline', taskId: t.taskId, total: items.length,
        truePositive: tp, falsePositive: fp, trueNegative: tn, falseNegative: fn, unknown, notRun,
        completion: ratio(tp + fp + tn + fn, items.length, pending),
        recall: ratio(tp, tp + fn + unknownPositive, unknownPositive), precision: ratio(tp, tp + fp, 0),
        falsePositiveRate: ratio(fp, fp + tn + unknownNegative, unknownNegative),
        autonomousModelScore: null, formalRun: false };
}
