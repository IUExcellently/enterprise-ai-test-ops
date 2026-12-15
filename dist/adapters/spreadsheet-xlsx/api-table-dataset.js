import { readCsv } from '../../core/table-intake/index.js';
import { prepareApiDataset, projectReadDataset } from '../../core/generation/api-table-dataset.js';
import { readXlsx } from './index.js';
/** 以同一份受限原始字节计算来源摘要并解表；调用方不能提供替换过的单元格。 */
function decodeApiDataset(bytes, format, sheetName) {
    if (format === 'csv') {
        if (sheetName !== undefined)
            throw new Error('CSV 不接受工作表选择');
        return prepareApiDataset(bytes, readCsv(bytes), 'csv');
    }
    if (format !== 'xlsx' || !sheetName)
        throw new Error('Excel 必须指定工作表');
    const found = readXlsx(bytes, true).filter(s => s.name === sheetName);
    if (found.length !== 1)
        throw new Error('无法唯一定位工作表');
    return prepareApiDataset(bytes, found[0], 'xlsx');
}
/** 保留原表行号和原件摘要；投影必须另行匹配受控目录、已审计划和映射。 */
export function readApiDataset(bytes, format, sheetName) {
    const dataset = decodeApiDataset(bytes, format, sheetName);
    return { ...dataset, readWorkflowProjection: projectReadDataset(dataset) };
}
