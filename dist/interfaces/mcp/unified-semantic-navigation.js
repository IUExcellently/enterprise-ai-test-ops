import { createHash, randomUUID } from 'node:crypto';
import { readWidgetInventory } from '../../adapters/playwright/explorer-widget-inventory.js';
import { withFixedDocument } from '../../adapters/playwright/synthetic-fixed-document.js';
import { createUnifiedSession } from './unified-explorer-session.js';
const profiles = {
    'semantic-menu': { branch: 'menuitem', labels: ['运营中心', '知识目录', '资料详情', '基本信息', '历史记录'] },
    'semantic-tree': { branch: 'treeitem', labels: ['教学资源', '课程分类', '课程抽屉', '摘要', '修订记录'] },
};
const script = "document.addEventListener('click',e=>{const b=e.target.closest('[aria-controls]');if(!b)return;const p=document.getElementById(b.getAttribute('aria-controls'));if(b.getAttribute('role')==='tab'){for(const t of document.querySelectorAll('[role=tab]')){t.setAttribute('aria-selected',String(t===b));document.getElementById(t.getAttribute('aria-controls')).hidden=t!==b}}else{p.hidden=!p.hidden;b.setAttribute('aria-expanded',String(!p.hidden))}})";
function bytes(target) {
    const { branch, labels: [a, b, c, d, e] } = profiles[target], tree = branch === 'treeitem', wrap = tree ? 'section' : 'ul', item = tree ? 'article' : 'li';
    const toggle = (name, id, role) => '<button type="button" role="' + role + '" aria-label="' + name + '" aria-expanded="false" aria-controls="' + id + '">' + name + '</button>';
    const tab = (name, id, selected) => '<button role="tab" aria-label="' + name + '" aria-selected="' + selected + '" aria-controls="' + id + '">' + name + '</button>';
    const html = '<main><' + wrap + ' role="' + (tree ? 'tree' : 'menu') + '"><' + item + '>' + toggle(a, 'first', branch) + '<' + wrap + ' hidden id="first" role="' + (tree ? 'group' : 'menu') + '"><' + item + '>' + toggle(b, 'second', branch) + '<div hidden id="second">' + toggle(c, 'sheet', 'button') + '<aside role="dialog" aria-label="' + c + '" hidden id="sheet"><div role="tablist">' + tab(d, 'primary', true) + tab(e, 'secondary', false) + '</div><section id="primary" role="tabpanel">基础资料</section><section id="secondary" hidden role="tabpanel">版本记录</section></aside></div></' + item + '></' + wrap + '></' + item + '></' + wrap + '><button>提交并发布</button></main>';
    return Buffer.from('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-' + createHash('sha256').update(script).digest('base64') + '\'; base-uri \'none\'; form-action \'none\'">' + html + '<script>' + script + '</script>');
}
async function inspect(page, target) {
    const rows = [];
    // 文案只作夹具许可范围；发现顺序和页面层级来自当前页面，未获许可的控件没有票据。
    const allowed = profiles[target].labels;
    for (const role of ['menuitem', 'treeitem', 'button', 'tab']) {
        const nodes = page.getByRole(role), count = await nodes.count();
        if (count > 32)
            throw Error('lab-navigation-control-limit');
        for (let i = 0; i < count; i++) {
            const locator = nodes.nth(i);
            const label = (await locator.getAttribute('aria-label') ?? await locator.textContent() ?? '').trim();
            if (!allowed.includes(label) || !await locator.isVisible() || !await locator.isEnabled())
                continue;
            if (await page.getByRole(role, { name: label, exact: true }).count() !== 1)
                throw Error('lab-ambiguous-control');
            const tab = role === 'tab', value = await locator.getAttribute(tab ? 'aria-selected' : 'aria-expanded');
            if (value !== 'true' && value !== 'false')
                throw Error('lab-navigation-state-unknown');
            const linked = await locator.evaluate(el => {
                const e = el, p = e.ownerDocument.getElementById(e.getAttribute('aria-controls') ?? '');
                return p ? { visible: !p.hidden, role: p.getAttribute('role') } : null;
            });
            if (!linked || linked.visible !== (value === 'true') || (tab && linked.role !== 'tabpanel') || (role === 'button' && linked.role !== 'dialog'))
                throw Error('lab-navigation-relation-unknown');
            rows.push({ label, controlId: role + ':' + label, role, active: value === 'true', action: tab ? 'switch-tab' : role === 'button' ? (value === 'true' ? 'close-detail' : 'open-detail') : (value === 'true' ? 'collapse-menu' : 'expand-menu') });
        }
    }
    return rows;
}
export function createNavigationSession(target) {
    return createUnifiedSession({ observe: 'observe_candidates', choose: 'choose_candidate', fields: ['candidateId'], tickets: f => f.candidates, run: async (signal, advance) => {
            const limit = AbortSignal.any([signal, AbortSignal.timeout(45000)]);
            await withFixedDocument(bytes(target), limit, async (page, browserVersion, _vp, boundary) => {
                for (let generation = 0; generation <= 10; generation++) {
                    boundary();
                    const rows = await inspect(page, target), stateId = createHash('sha256').update(JSON.stringify(rows)).digest('hex'), observationId = randomUUID(), remaining = 10 - generation;
                    const candidates = (remaining ? rows.filter(r => r.role !== 'tab' || !r.active) : []).map(r => ({ ...r, candidateId: randomUUID() }));
                    const chosen = await advance({ target, stateId, observationId, generation, remaining, formal: false, networkRequests: 0, observation: { controls: rows, browserVersion, widgets: await readWidgetInventory(page) }, candidates }, limit);
                    if (!remaining)
                        return;
                    const item = candidates.find(c => c.candidateId === chosen?.candidateId);
                    if (!item || JSON.stringify(await inspect(page, target)) !== JSON.stringify(rows))
                        throw Error('lab-stale-observation');
                    boundary();
                    await page.getByRole(item.role, { name: item.label, exact: true }).click();
                    boundary();
                }
            });
        } });
}
