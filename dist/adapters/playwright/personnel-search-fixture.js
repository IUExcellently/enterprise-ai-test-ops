import { createHash } from 'node:crypto';
export const personnelTarget = 'synthetic-personnel-search';
/** 固定打包的合成人员目录；不含账号、远端资源或可提交表单。 */
export function personnelSearchFixtureBytes(mode = 'normal') {
    if (!['normal', 'fault', 'recovery'].includes(mode))
        throw Error('lab-unknown-mode');
    const code = mode === 'fault' ? 'void 0;' : "const box=document.querySelector('input');box.addEventListener('input',()=>{for(const li of document.querySelectorAll('li'))li.hidden=!li.textContent.includes(box.value);});";
    const css = 'ul{min-height:1em}', styleHash = createHash('sha256').update(css).digest('base64');
    const hash = createHash('sha256').update(code).digest('base64');
    return Buffer.from(`<!doctype html><html lang="zh"><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';script-src 'sha256-${hash}';style-src 'sha256-${styleHash}';form-action 'none';base-uri 'none'"><style>${css}</style><title>合成人员目录</title><main><label>人员查询<input type="search" autocomplete="off"></label><ul aria-label="查询结果"><li>合成甲</li><li>合成乙</li><li>合成丙</li></ul></main><script>${code}</script></html>`);
}
