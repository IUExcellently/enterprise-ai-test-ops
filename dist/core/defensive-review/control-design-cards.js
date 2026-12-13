import { prepareDefensiveReview } from './index.js';
// 指向项目已存在的控制目录；内容仅是人工审查的候选设计，不生成探测请求或脚本。
const cards = {
    'parameter-binding': ['检查服务端查询调用的参数绑定和允许的输入类型。', '以普通名称与合成编号核对查询文本保持固定，值由绑定参数传入。', '记录接口位置、绑定参数个数及人工结论；不保存查询值。'],
    'orm-binding': ['检查 ORM 原生查询边界。', '人工核对 ORM 查询构建器与预编译参数的对应关系。', '记录代码版本、调用位置及人工复核结论。'],
    'context-encoding': ['检查业务文本在指定渲染上下文保持为数据。', '分开检查普通文本、属性与经审富文本各自使用的编码或净化路径。', '保留上下文类别和处理方式，不采集 DOM 或页面内容。'],
    'auth-session': ['核对匿名及过期会话的明确拒绝契约。', '离线核对合成响应样本；实际环境行为必须另有授权和原生证据。', '仅记录样本类型和响应是否匹配，不留身份凭证。'],
    'access-isolation': ['区分角色、对象归属与租户范围。', '分别核对自有对象、角色拒绝及跨租户拒绝的离线合成样本。', '保留样本编号、允许字段集合是否匹配和未验证范围。'],
    'sensitive-redaction': ['核对公开响应及报告不会暴露测试隐私标记。', '仅使用无真实价值的固定合成哨兵。', '只留标记类别，不回传原文。'],
    'bounded-errors': ['核对错误公开投影与内部诊断分离。', '核对受限的错误码和已约定公开字段。', '不记录原始响应或调试明文。'],
};
export function designOfflineControlCards(input) {
    const plan = prepareDefensiveReview(input);
    return {
        sourceDigest: plan.sourceDigest, inventoryDigest: plan.inventoryDigest, executionStatus: 'not-run',
        authorizesExecution: false, authority: 'project-control-catalog-v1',
        cards: plan.checks.flatMap(check => {
            if (check.applicability !== 'in-scope' || !Object.hasOwn(cards, check.control))
                return [];
            const [objective, verification, minimalRecord] = cards[check.control];
            return [{ surface: check.surface, control: check.control, artifactDigest: check.artifactDigest,
                    objective, verification, minimalRecord, reviewStatus: check.reviewStatus }];
        }),
        unresolved: plan.checks.filter(c => c.applicability === 'unknown').map(c => c.control),
        otherInScope: plan.checks.filter(c => c.applicability === 'in-scope' && !Object.hasOwn(cards, c.control)).map(c => c.control),
    };
}
