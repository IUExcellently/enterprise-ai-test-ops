import { describe, expect, it } from 'vitest';
import { decodeLinuxProcessControls, createWorkerSession, inspectWorkerHost, runWorkerDiagnostic } from './index.js';

describe('独立浏览器工作器控制协议', () => {
  const setup = (clock?: () => number) => {
    const s = createWorkerSession(clock);
    const { protocol, session, challenge } = s.hello;
    return (action: string, rest = {}) => s.exchange(Buffer.from(JSON.stringify({ protocol, session, challenge, action, ...rest })));
  };
  it('平台自述不授予许可；提交后不能重放', () => {
    const call = setup();
    const h = 'sha256:' + 'a'.repeat(64);
    expect(inspectWorkerHost().formalReady).toBe(false);
    expect(call('submit', { task: '1'.repeat(32), plan: h, permit: h, policy: h, target: 'synthetic-personnel-search', timeoutMs: 30000 }))
      .toMatchObject({ state: 'blocked', consumedPermit: false, nativeRun: null, evidenceCount: 0 });
    expect(() => call('status')).toThrow();
  });
  it('拒绝未知动作、越权字段、挑战错配及超大帧；取消即关闭', () => {
    const call = setup();
    for (const run of [() => call('shell'), () => call('status', { url: 'unapproved' }), () => call('status', { challenge: 'wrong' }), () => call('x'.repeat(3000))]) expect(run).toThrow();
    expect(call('cancel').state).toBe('cancelled');
    expect(() => call('cancel')).toThrow();
  });
  it('请求预算和绝对截止时间拒绝继续', () => {
    const call = setup();
    for (let i = 0; i < 16; i++) expect(call('status').state).toBe('ready');
    expect(() => call('status')).toThrow();
    let now = 0;
    const timed = setup(() => now);
    now = 30000;
    expect(() => timed('status')).toThrow();
  });
});

it('真实子进程执行查询、拒绝合成提交、取消；未运行浏览器', async () => {
  expect(await runWorkerDiagnostic('status')).toMatchObject({ state: 'ready' });
  expect(await runWorkerDiagnostic('submit')).toMatchObject({ state: 'blocked', consumedPermit: false, nativeRun: null });
  expect(await runWorkerDiagnostic('cancel')).toMatchObject({ state: 'cancelled' });
  await expect(runWorkerDiagnostic('status', AbortSignal.abort())).rejects.toThrow();
});

it('Linux 控制位解析保留未知；工程样本不作为来宾接受证明', () => {
  expect(decodeLinuxProcessControls('NoNewPrivs: 1\nSeccomp: 2\nCapEff: 0000000000000000')).toEqual({
    noNewPrivileges: true, seccompFilter: true, noEffectiveCapabilities: true,
  });
  expect(decodeLinuxProcessControls('NoNewPrivs: 1\nNoNewPrivs: 0\nSeccomp: -1')).toEqual({
    noNewPrivileges: null, seccompFilter: null, noEffectiveCapabilities: null,
  });
});
