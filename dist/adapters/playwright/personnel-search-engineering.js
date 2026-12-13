import { parsePersonnelEngineeringPlan } from '../../core/project-explorer/personnel-engineering-plan.js';
import { personnelSearchFixtureBytes, personnelTarget } from './personnel-search-fixture.js';
const names = ['合成甲', '合成乙', '合成丙'];
/** 仅用于受控工程测试，非阶段 E 入口；不接受任何 URL、定位器、自由文本或脚本。 */
export async function inspectPersonnelSearchFixture(page, mode, planBytes) {
    const steps = parsePersonnelEngineeringPlan(planBytes);
    const url = 'data:text/html;base64,' + personnelSearchFixtureBytes(mode).toString('base64');
    const check = () => { if (page.url() !== url || page.frames().length !== 1)
        throw Error('personnel-fixture-mismatch'); };
    check();
    const box = page.getByRole('searchbox', { name: '人员查询', exact: true }), list = page.getByRole('list', { name: '查询结果', exact: true });
    const facts = [];
    let previous = '';
    for (const s of steps) {
        check();
        if (await box.count() !== 1 || await list.count() !== 1 || (await list.getByRole('listitem').count() > 0 && !await list.isVisible()) || !await box.isEditable() || await box.inputValue() !== previous)
            throw Error('personnel-precondition');
        if (s.action === 'clear')
            await box.clear({ timeout: 2000 });
        else
            await box.fill(s.token, { timeout: 2000 });
        previous = s.token;
        check();
        if (await box.inputValue() !== previous)
            throw Error('personnel-input-mismatch');
        const actual = await list.getByRole('listitem').allTextContents();
        check();
        if (actual.length > 3 || actual.some(x => !names.some(n => n === x)))
            throw Error('personnel-observation-out-of-scope');
        facts.push({ stepId: s.stepId, action: s.action, token: s.token, expectedCount: s.expectedItems.length, actualCount: actual.length, expectedItems: [...s.expectedItems], actualItems: actual,
            passed: s.expectedItems.length === actual.length && s.expectedItems.every((v, i) => actual[i] === v) });
    }
    return { target: personnelTarget, mode, engineeringOnly: true, executionAuthorized: false, observations: facts, passed: facts.every(x => x.passed) };
}
