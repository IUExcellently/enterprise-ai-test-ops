import { createHash } from 'node:crypto';
const profiles = {
    'semantic-menu': { branch: 'menuitem', labels: ['运营中心', '知识目录', '资料详情', '基本信息', '历史记录'] },
    'semantic-tree': { branch: 'treeitem', labels: ['教学资源', '课程分类', '课程抽屉', '摘要', '修订记录'] },
};
const script = "document.addEventListener('click',e=>{const b=e.target.closest('[aria-controls]');if(!b)return;const p=document.getElementById(b.getAttribute('aria-controls'));if(b.getAttribute('role')==='tab'){for(const t of document.querySelectorAll('[role=tab]')){t.setAttribute('aria-selected',String(t===b));document.getElementById(t.getAttribute('aria-controls')).hidden=t!==b}}else{p.hidden=!p.hidden;b.setAttribute('aria-expanded',String(!p.hidden))}})";
export function navigationFixtureBytes(target) {
    const { branch, labels: [a, b, c, d, e] } = profiles[target], tree = branch === 'treeitem', wrap = tree ? 'section' : 'ul', item = tree ? 'article' : 'li';
    const toggle = (name, id, role) => '<button type="button" role="' + role + '" aria-label="' + name + '" aria-expanded="false" aria-controls="' + id + '">' + name + '</button>';
    const tab = (name, id, selected) => '<button role="tab" aria-label="' + name + '" aria-selected="' + selected + '" aria-controls="' + id + '">' + name + '</button>';
    const html = '<main><' + wrap + ' role="' + (tree ? 'tree' : 'menu') + '"><' + item + '>' + toggle(a, 'first', branch) + '<' + wrap + ' hidden id="first" role="' + (tree ? 'group' : 'menu') + '"><' + item + '>' + toggle(b, 'second', branch) + '<div hidden id="second">' + toggle(c, 'sheet', 'button') + '<aside role="dialog" aria-label="' + c + '" hidden id="sheet"><div role="tablist">' + tab(d, 'primary', true) + tab(e, 'secondary', false) + '</div><section id="primary" role="tabpanel">基础资料</section><section id="secondary" hidden role="tabpanel">版本记录</section></aside></div></' + item + '></' + wrap + '></' + item + '></' + wrap + '><button>提交并发布</button></main>';
    return Buffer.from('<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'sha256-' + createHash('sha256').update(script).digest('base64') + '\'; base-uri \'none\'; form-action \'none\'">' + html + '<script>' + script + '</script>');
}
