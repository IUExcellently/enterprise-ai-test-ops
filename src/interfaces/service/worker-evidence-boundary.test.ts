import { describe, expect, it } from 'vitest';
import { runFixedResourceTask } from '../../adapters/browser-worker/resource-task.js';
import { isCollectedFormalUiNative } from './formal-ui-native.js';

describe('工作器工程结果与原生 UI 采证边界', () => {
  it('实际完成的跨线程固定工程任务及其拷贝不能成为正式浏览器观测', async () => {
    const fact = await runFixedResourceTask();
    expect(fact).toMatchObject({ state:'completed', formalReady:false, nativeRun:null, evidenceCount:0 });
    expect(isCollectedFormalUiNative(fact)).toBe(false);
    expect(isCollectedFormalUiNative({...fact,formalReady:true,browserVersion:'fixture'})).toBe(false);
  });
});
