import { expect, it } from 'vitest';
import { reviewApiPlan } from './api-plan.js';

const step = { id: 'rooms', path: '/api/rooms', expect: { status: 200, json: { field: 'count', value: 2 } } };
const plan = { version: 1, target: 'http://127.0.0.1:8080/', steps: [step] };
const read = (text: string) => reviewApiPlan(Buffer.from(text));
it('审核绑定原始字节', () => {
  const a = read(JSON.stringify(plan));
  expect(a.plan).toEqual(plan);
  expect(a.sha256).not.toEqual(read(JSON.stringify(plan, null, 2)).sha256);
});
it('拒绝扩大范围、隐蔽字段和超限输入', () => {
  for (const target of ['https://127.0.0.1:8080/', 'http://localhost:8080/', 'http://127.0.0.1:80/', 'http://127.0.0.1:65536/', plan.target+'?x']) {
    expect(() => read(JSON.stringify({...plan, target}))).toThrow();
  }
  for (const path of ['//a', '/../x', '/%2e', '/a?x', '/a\\b', '/a#x', '/a\n']) {
    expect(() => read(JSON.stringify({...plan, steps:[{...step, path}]}))).toThrow();
  }
  for (const steps of [[], [step,step], [{...step, method:'POST'}], Array(17).fill(step)]) {
    expect(() => read(JSON.stringify({...plan,steps}))).toThrow();
  }
  const s = JSON.stringify(plan);
  for (const bad of [s.replace('"version"', '"version":1,"version"'), s.replace('"status"', '"status":200,"st\\u0061tus"'), s.replace('"status"', '"__proto__":{},"status"'), s.replace('"count"', '"constructor"'), s.replace('"version":1','"version":NaN'), ' '.repeat(16385)+s, '\ufeff'+s]) expect(() => read(bad)).toThrow();
});
