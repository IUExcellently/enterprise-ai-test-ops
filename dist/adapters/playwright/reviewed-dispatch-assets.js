import { isJointPersonnelMode } from '../../core/ui-reference/personnel-scenario.js';
import { ownedPersonnelScenarioBytes } from './personnel-joint-fixture.js';
import { workorderV7Bytes } from './workorder-v7-fixture.js';
import { createHash } from 'node:crypto';
import { personnelSearchFixtureBytes, personnelTarget } from './personnel-search-fixture.js';
import { dispatchFixtureBytes } from './dispatch-fixture.js';
export const oldTarget = 'synthetic-loopback-dispatch', courseTarget = 'synthetic-training-session';
/** 仅选取包内固定字节；目标标识不解释成路径、URL 或浏览器脚本。 */
function sourceFixtureBytes(mode, target) {
    if (target === 'synthetic-workorder-navigation')
        return workorderV7Bytes(mode);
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
// 信任锚来自已审核的既有资产字节，不在执行时从候选文档学习摘要。
const pins = {
    'synthetic-personnel-search': ['898a05e1ad265a70ea0d11ab04d1278df1a000d4a7d943b4eb1bdabf8b8ef54b', '4e9c532a821ec26ebbfe9a282cee1be840fdc50eca7bc5a87c396ced901ec070'],
    'synthetic-training-session': ['1070fdba0976b19089d1400b6639261e17cd3c02da3435ddb15e9b95d1704b0a', '7d50053b0a5931fbd44b9a29f91c6f7d5f0585e5f43f44e2aa00356cef89e4fd'],
    'synthetic-workorder-navigation': ['7909500af24f8c706418f8fadb0813f8e1430a68ed8a7d3cb7dda15fe55263d8', 'bbfe66159736e3b56cce9e1fa5a1070fd4a61d536af5742a63bdeece77748b1e'],
    'synthetic-room-booking': ['1c2c7c469bd84aac1a32126540bef01ecab07639f27dc0438f9e30f88df46d9c', '25b47a5c2621cac72b6185ee5fcff4bf15b525107eb8270b888d516c937dd624'],
    'synthetic-loopback-dispatch': ['ba9257d9b78808bc7509ca5eb674ea03cd31011d33232b625bc2277b5c26ce0b', 'b8730ab6d2fbe1654a635637a73b2f0ad0f159a859d8e52f811bb6d29106fb25']
};
export function reviewedFixtureBytes(mode, target) {
    if (isJointPersonnelMode(mode)) {
        if (target !== personnelTarget)
            throw Error('dispatch-fixture-scope');
        return ownedPersonnelScenarioBytes(mode);
    }
    if (!Object.hasOwn(pins, target) || !['normal', 'fault', 'recovery'].includes(mode))
        throw Error('dispatch-fixture-scope');
    const bytes = sourceFixtureBytes(mode, target);
    if (createHash('sha256').update(bytes).digest('hex') !== pins[target][mode === 'fault' ? 1 : 0])
        throw Error('dispatch-fixture-pin');
    return bytes;
}
