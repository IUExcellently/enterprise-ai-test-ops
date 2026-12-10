/** 一次已审操作中的请求顺序。这里只比较事实，不启动浏览器、不转发网络或签发授权。 */
export function prepareScenarioRouteFence(review, step) {
    const op = review.operations[step - 1];
    if (!Number.isSafeInteger(step) || !(op?.op === 'navigate' || op?.op === 'submit'))
        throw Error('scenario-no-reviewed-route');
    const rule = op.request;
    const url = new URL(rule.path, review.target).href;
    const redirect = rule.redirect === null ? null : new URL(rule.redirect, review.target).href;
    let stage = 'request';
    const deny = () => { stage = 'denied'; return false; };
    return {
        request(r) {
            if (r.topLevel !== true)
                return deny();
            if (stage === 'request' && r.method === rule.method && r.url === url) {
                stage = 'response';
                return true;
            }
            if (stage === 'redirect-request' && r.method === 'GET' && r.url === redirect) {
                stage = 'redirect-response';
                return true;
            }
            return deny();
        },
        response(r) {
            if (stage === 'response' && redirect !== null) {
                // 只接受固定相对 303，绝不跟随来源自报的绝对地址；调用者还须阻止原生自动跳转。
                if (r.status !== 303 || r.location !== rule.redirect)
                    return deny();
                stage = 'redirect-request';
                return true;
            }
            if (((stage === 'response' && redirect === null) || stage === 'redirect-response') && r.status === 200 && r.location === undefined) {
                stage = 'done';
                return true;
            }
            return deny();
        },
        complete(currentUrl) {
            return stage === 'done' && currentUrl === (redirect ?? url);
        },
    };
}
