import { setTimeout as pause } from 'node:timers/promises';
import { compileEfficientWeb } from '../../core/generation/efficient-web.js';
// 桥仍由宿主负责取消和进程清理。超时后仅标记未知，不能重发。
async function bounded(task, signal) {
    let stop;
    const cancelled = new Promise((_, reject) => {
        stop = () => reject(Error('bridge-cancelled'));
        if (signal.aborted)
            stop();
        else
            signal.addEventListener('abort', stop, { once: true });
    });
    try {
        return await Promise.race([task, cancelled]);
    }
    finally {
        signal.removeEventListener('abort', stop);
    }
}
// 缺失或非法的展开状态不能当作已收起；仅接受控件明确声明的布尔状态。
function expanded(value) {
    if (value !== 'true' && value !== 'false')
        throw Error('invalid-expanded-state');
    return value === 'true';
}
function locate(page, target) {
    if (target.by === 'label')
        return page.getByLabel(target.name, { exact: true });
    if (target.by === 'text')
        return page.getByText(target.name, { exact: true });
    return page.getByTestId(target.name);
}
/** 内部执行端口，不授予任何权限。调用前宿主须已隔离及核验页面、动作和采证范围，并负责信号取消时关闭会话。 */
export async function runEfficientWeb(page, input, pinnedDigest, signal, verifyBoundary, bridge = {}) {
    const { plan, planDigest } = compileEfficientWeb(input);
    if (planDigest !== pinnedDigest || typeof verifyBoundary !== 'function' ||
        plan.steps.some(s => s.op === 'navigate' && typeof bridge.navigate !== 'function' ||
            s.op === 'expect-response' && typeof bridge.responseStatus !== 'function'))
        throw Error('efficient-web-admission');
    const stop = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
    const observed = [];
    let completed = 0;
    const result = (status) => ({
        status, planDigest, completed, observed, remaining: plan.steps.length - completed,
        modelCalls: 0, formalReady: false, nativeRun: null, evidenceCount: 0,
        intervention: status === 'Unknown' ? 'reconcile-before-retry' : status === 'Failed' ? 'review-failure' : null,
    });
    stop.throwIfAborted();
    const ctx = page.context(), frame = page.mainFrame();
    let drift = false;
    const invalidate = () => { drift = true; };
    // 只在本轮监听声明过的路径，不保留正文、头或查询串。桥提供的状态不能替代真实请求。
    const paths = new Set(plan.steps.flatMap(s => s.op === 'expect-response' ? [s.path] : []));
    let activePath;
    const requests = new Map();
    const statuses = new Map();
    const onRequest = (request) => {
        try {
            const url = new URL(request.url());
            if (!paths.has(url.pathname))
                return;
            const origin = new URL(page.url()).origin;
            if (activePath !== url.pathname || origin === 'null' || url.href !== origin + url.pathname || requests.has(url.pathname) ||
                request.frame() !== frame || request.redirectedFrom() || request.method() !== 'GET' || request.postData() !== null ||
                !['fetch', 'xhr'].includes(request.resourceType()))
                return invalidate();
            requests.set(url.pathname, request);
        }
        catch {
            invalidate();
        }
    };
    const onResponse = (response) => {
        try {
            const path = new URL(response.url()).pathname;
            if (!paths.has(path))
                return;
            if (activePath !== path || requests.get(path) !== response.request() || statuses.has(path) || response.fromServiceWorker())
                return invalidate();
            statuses.set(path, response.status());
        }
        catch {
            invalidate();
        }
    };
    if (paths.size) {
        page.on('request', onRequest);
        page.on('response', onResponse);
    }
    ctx.on('page', invalidate);
    page.on('frameattached', invalidate);
    page.on('download', invalidate);
    try {
        for (const step of plan.steps) {
            const deadline = performance.now() + 2500;
            const budget = AbortSignal.any([stop, AbortSignal.timeout(2500)]);
            const guard = () => {
                budget.throwIfAborted();
                const checked = verifyBoundary(page);
                if (checked !== undefined || drift || page.isClosed() || ctx.pages().length !== 1 || ctx.pages()[0] !== page ||
                    page.frames().length !== 1 || page.mainFrame() !== frame)
                    throw Error('efficient-web-boundary');
                const timeout = Math.ceil(deadline - performance.now());
                if (timeout < 1)
                    throw Error('efficient-web-timeout');
                return timeout;
            };
            guard();
            let matched;
            if (step.op === 'navigate') {
                await bounded(bridge.navigate(step.path, budget), budget);
            }
            else if (step.op === 'expect-response') {
                // 先等页面自己的实际响应，再调用只读核对桥；桥不能触发或补足缺失请求。
                while (!statuses.has(step.path)) {
                    guard();
                    await pause(10, undefined, { signal: budget });
                }
                activePath = undefined;
                guard();
                const status = await bounded(bridge.responseStatus(step.path, budget), budget);
                if (!Number.isInteger(status) || status < 100 || status > 599 || statuses.get(step.path) !== status)
                    throw Error('invalid-observation');
                matched = status === step.expected;
            }
            else {
                const control = locate(page, step.target);
                // 控件必须唯一存在。未找到不能作为隐藏或业务失败的依据。
                await control.waitFor({ state: 'attached', timeout: guard() });
                if (await control.count() !== 1)
                    throw Error('ambiguous-control');
                switch (step.op) {
                    case 'click': {
                        const timeout = guard();
                        const next = plan.steps[completed + 1];
                        // 只在已核验控件的点击窗口接收紧邻断言声明的路径；此前或此后的同路径请求均为歧义。
                        if (next?.op === 'expect-response')
                            activePath = next.path;
                        await control.click({ timeout });
                        break;
                    }
                    case 'hover':
                        await control.hover({ timeout: guard() });
                        break;
                    case 'blur':
                        await control.blur({ timeout: guard() });
                        break;
                    case 'check':
                        await control.check({ timeout: guard() });
                        break;
                    case 'uncheck':
                        await control.uncheck({ timeout: guard() });
                        break;
                    case 'press':
                        await control.press(step.key, { timeout: guard() });
                        break;
                    case 'fill':
                        await control.fill(step.value, { timeout: guard() });
                        break;
                    case 'select':
                        await control.selectOption({ label: step.value }, { timeout: guard() });
                        break;
                    default: {
                        // 只重复读取，不重放任何动作。状态变化期间保留有界等待窗口。
                        for (;;) {
                            const timeout = guard();
                            const actual = step.op === 'expect-visible' ? await control.isVisible() :
                                step.op === 'expect-checked' ? await control.isChecked({ timeout }) :
                                    step.op === 'expect-enabled' ? await control.isEnabled({ timeout }) :
                                        step.op === 'expect-expanded' ? expanded(await control.getAttribute('aria-expanded', { timeout })) :
                                            step.op === 'expect-text' ? await control.innerText({ timeout }) : await control.inputValue({ timeout });
                            if (await control.count() !== 1)
                                throw Error('ambiguous-observation');
                            matched = actual === step.expected;
                            if (matched || guard() <= 150)
                                break;
                            await pause(40, undefined, { signal: budget });
                        }
                    }
                }
            }
            guard();
            completed++;
            if (matched !== undefined) {
                observed.push(matched);
                if (!matched)
                    return result('Failed');
            }
        }
        return result('Passed');
    }
    catch {
        return result('Unknown');
    }
    finally {
        if (paths.size) {
            page.off('request', onRequest);
            page.off('response', onResponse);
        }
        ctx.off('page', invalidate);
        page.off('frameattached', invalidate);
        page.off('download', invalidate);
    }
}
