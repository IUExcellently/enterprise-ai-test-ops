export function issue(severity, code, file, message, extra = {}) {
    return { severity, code, file, message, ...extra };
}
/** 码点顺序比较，不受运行环境区域设置影响。 */
export function compareText(a, b) {
    return a < b ? -1 : a > b ? 1 : 0;
}
/** 按 文件、行、字段位置、代码、说明 排序，保证输出与扫描顺序无关。 */
export function sortIssues(issues) {
    return [...issues].sort((a, b) => compareText(a.file, b.file) ||
        (a.line ?? 0) - (b.line ?? 0) ||
        compareText(a.pointer ?? '', b.pointer ?? '') ||
        compareText(a.code, b.code) ||
        compareText(a.message, b.message));
}
/** 把控制字符转义后再输出，防止文件名或键名中的控制字符干扰终端。 */
export function printable(text, maxLength = 120) {
    // eslint-disable-next-line no-control-regex
    const escaped = text.replace(/[\u0000-\u001f\u007f-\u009f]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
    return escaped.length > maxLength ? `${escaped.slice(0, maxLength)}…` : escaped;
}
/** JSON Pointer 片段转义（RFC 6901）。 */
export function pointerOf(...segments) {
    return segments.map((s) => `/${String(s).replace(/~/g, '~0').replace(/\//g, '~1')}`).join('');
}
