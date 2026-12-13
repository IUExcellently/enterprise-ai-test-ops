import { createHash } from 'node:crypto';
import { personnelSearchFixtureBytes, personnelTarget } from './personnel-search-fixture.js';
import { dispatchFixtureBytes } from './dispatch-fixture.js';
export const oldTarget = 'synthetic-loopback-dispatch', courseTarget = 'synthetic-training-session';
/** 仅选取包内固定字节；目标标识不解释成路径、URL 或浏览器脚本。 */
export function reviewedFixtureBytes(mode, target) {
    if (target === 'synthetic-room-booking') {
        if (!['normal', 'fault', 'recovery'].includes(mode))
            throw Error('dispatch-fixture-scope');
        const script = "const a=document.querySelector('input[type=checkbox]'),b=document.querySelector('input[type=text]');a.onchange=()=>{b.readOnly=" + (mode === 'fault' ? 'true' : '!a.checked') + "};";
        const hash = createHash('sha256').update(script).digest('base64');
        return Buffer.from(`<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'; connect-src 'none'"><main><h1>会议室预约</h1><label><input type=checkbox>需要设备</label><label>设备说明<input type=text readonly></label></main><script>${script}</script>`);
    }
    if (target === personnelTarget)
        return personnelSearchFixtureBytes(mode);
    if (target === oldTarget)
        return dispatchFixtureBytes(mode);
    if (target !== courseTarget || !['normal', 'fault', 'recovery'].includes(mode))
        throw Error('dispatch-fixture-scope');
    const script = "const s=document.getElementById('where'),x=document.getElementById('desk');s.addEventListener('change',()=>{x.hidden=s.selectedIndex!==1;x.required=!x.hidden;x.disabled=" + (mode === 'fault' ? 'true' : 'x.hidden') + "});";
    const hash = createHash('sha256').update(script).digest('base64');
    return Buffer.from(`<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${hash}'; base-uri 'none'; form-action 'none'; connect-src 'none'"><main><h1>课程登记</h1><fieldset><legend>上课地点</legend><select id="where" aria-label="参加方式"><option value="online">远程</option><option value="onsite">到场</option></select></fieldset><aside><input id="desk" aria-label="座位号" hidden disabled></aside></main><script>${script}</script>`);
}
