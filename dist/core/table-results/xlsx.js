// 只生成固定的无宏工作簿；外部输入只能进入纯文本单元格。
import { crc32 } from 'node:zlib';
const xml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const main = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const office = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const pkg = 'http://schemas.openxmlformats.org/package/2006/relationships';
function escapeText(s) {
    if (s.length > 32767 || /_x[0-9a-f]{4}_/i.test(s))
        throw new Error('单元格不可无损导出');
    for (const char of s) {
        const cp = char.codePointAt(0);
        if (!(cp === 9 || cp === 10 || cp === 13 || (cp >= 32 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0xfffd) || cp >= 0x10000))
            throw new Error("单元格含不合法的 XML 字符");
    }
    return s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('\r', '&#13;');
}
function col(n) { return n > 26 ? col(Math.floor((n - 1) / 26)) + col((n - 1) % 26 + 1) : String.fromCharCode(64 + n); }
export function writeResultWorkbook(rows) {
    return writeResultWorkbookSheets([{ name: '测试结果', rows }]);
}
/** 仅支持有限个纯文本工作表，整簿累计限额；单工作表兼容原有报告。 */
export function writeResultWorkbookSheets(sheets) {
    if (!sheets.length || sheets.length > 12 || new Set(sheets.map(s => s.name.toLowerCase())).size !== sheets.length ||
        sheets.some(s => !s.name || s.name.length > 31 || !/^[\p{L}\p{N} _-]+$/u.test(s.name)))
        throw Error('工作表名称或数量越界');
    let bytes = 0, totalRows = 0;
    const definitions = sheets.map(({ name, rows }, index) => {
        if (!rows.length || (totalRows += rows.length) > 30000)
            throw new Error('结果行数越界');
        if (sheets.length === 1 && rows.length > 20000)
            throw new Error('结果行数越界');
        const lines = [];
        for (const [i, row] of rows.entries()) {
            if (!row.length || row.length > 200)
                throw new Error('结果列数越界');
            let line = '<row r="' + (i + 1) + '">';
            for (const [j, value] of row.entries()) {
                line += '<c r="' + col(j + 1) + (i + 1) + '" t="inlineStr"><is><t xml:space="preserve">' + escapeText(String(value)) + '</t></is></c>';
                if (line.length > 16 * 1024 * 1024)
                    throw new Error('工作簿超出容量');
            }
            line += '</row>';
            bytes += Buffer.byteLength(line);
            if (bytes > 16 * 1024 * 1024)
                throw new Error('工作簿超出容量');
            lines.push(line);
        }
        return { name, n: index + 1, body: '<worksheet xmlns="' + main + '"><sheetData>' + lines.join('') + '</sheetData></worksheet>' };
    });
    const rel = (n, type, target) => '<Relationship Id="rId' + n + '" Type="' + office + '/' + type + '" Target="' + target + '"/>';
    const rels = (body) => '<Relationships xmlns="' + pkg + '">' + body + '</Relationships>';
    const entries = [
        ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' + definitions.map(({ n }) => '<Override PartName="/xl/worksheets/sheet' + n + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>'],
        ['_rels/.rels', rels(rel(1, 'officeDocument', 'xl/workbook.xml'))],
        ['xl/workbook.xml', '<workbook xmlns="' + main + '" xmlns:r="' + office + '"><sheets>' + definitions.map(({ n, name }) => '<sheet name="' + name + '" sheetId="' + n + '" r:id="rId' + n + '"/>').join('') + '</sheets></workbook>'],
        ['xl/_rels/workbook.xml.rels', rels(definitions.map(({ n }) => rel(n, 'worksheet', 'worksheets/sheet' + n + '.xml')).join(''))],
        ...definitions.map(({ n, body }) => ['xl/worksheets/sheet' + n + '.xml', body]),
    ];
    const local = [], directory = [];
    let offset = 0;
    for (const [name, body] of entries) {
        const path = Buffer.from(name), data = Buffer.from(xml + body), crc = crc32(data);
        const h = Buffer.alloc(30);
        h.writeUInt32LE(0x04034b50);
        h.writeUInt16LE(20, 4);
        h.writeUInt16LE(33, 12);
        h.writeUInt32LE(crc, 14);
        h.writeUInt32LE(data.length, 18);
        h.writeUInt32LE(data.length, 22);
        h.writeUInt16LE(path.length, 26);
        const c = Buffer.alloc(46);
        c.writeUInt32LE(0x02014b50);
        c.writeUInt16LE(20, 4);
        h.copy(c, 6, 4, 28);
        c.writeUInt32LE(offset, 42);
        directory.push(c, path);
        local.push(h, path, data);
        offset += h.length + path.length + data.length;
    }
    const central = Buffer.concat(directory), end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50);
    end.writeUInt16LE(entries.length, 8);
    end.writeUInt16LE(entries.length, 10);
    end.writeUInt32LE(central.length, 12);
    end.writeUInt32LE(offset, 16);
    return Buffer.concat([...local, central, end]);
}
