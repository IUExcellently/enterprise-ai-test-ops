import { expect, it } from 'vitest';
import { correlateCandidates } from './model.js';

it('仅关联不同配置的相同用例与失败观察，不输出原始文本', () => {
  const first = { id: 'c1', configuration: 'desktop', caseId: 't', step: 's', assertion: 'a', expected: 'visible', actual: 'private observation' };
  const second = { ...first, id: 'c2', configuration: 'mobile' };
  expect(correlateCandidates([second, first])).toEqual([{ status: 'suspected', caseId: 't', candidateIds: ['c1', 'c2'], rootCause: null }]);
  for (const patch of [{ caseId: 'u' }, { configuration: 'desktop' }, { assertion: 'b' }, { step: 'b' }, { actual: 'other' }, { expected: 'other' }, { actual: '' }])
    expect(correlateCandidates([first, { ...second, ...patch }])).toEqual([]);
  expect(correlateCandidates([])).toEqual([]);
});
