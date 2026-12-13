import { createHash } from 'node:crypto';
import {} from '../table-intake/index.js';
// 只接收受信表格适配器从同一批原始字节解出的工作表；数据设计不签发运行或写入许可。
export function prepareApiDataset(sourceBytes, sheet, format) {
    if (!sourceBytes.length || sourceBytes.length > 4 * 1024 * 1024 || !['csv', 'xlsx'].includes(format) ||
        sheet.rows.length < 2 || sheet.rows.length > 129 || sheet.merges?.length || sheet.rows[0]?.values.join(',') !== 'id,quantity' ||
        sheet.rows[0]?.values.length !== 2)
        throw new Error('不支持的合成数据集');
    const seen = new Set();
    let prior = sheet.rows[0].row;
    const rows = sheet.rows.slice(1).map(row => {
        const [id, value] = row.values;
        if (!Number.isSafeInteger(row.row) || row.row <= prior || row.values.length !== 2 || !id || !/^[a-z][a-z0-9-]{0,31}$/.test(id) ||
            seen.has(id) || !value || !/^(-?[1-9][0-9]{0,3}|0)$/.test(value))
            throw new Error('合成数据行无效');
        prior = row.row;
        seen.add(id);
        return { sourceRow: row.row, id, quantity: Number(value) };
    });
    return { kind: 'synthetic-api-dataset', format, sourceDigest: 'sha256:' + createHash('sha256').update(sourceBytes).digest('hex'),
        sheet: sheet.name, rows, executionAuthorized: false };
}
