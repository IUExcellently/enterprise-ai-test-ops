# 独立合成图书馆 API 验收

这是合成功能样例，不是可对外运行的服务。只绑定随机高端口的 IPv4 环回地址，只接受两条只读请求。不存在真实用户、凭证或数据写入。

- `requirements.md` 与 `outline.json` 可作为消费者输入。
- `app.mjs` 和 `scripts/verify-independent-api.mjs` 属于评测侧，不提供给生成计划的宿主，也不复制到消费者目录。
- 运行 `TESTOPS_INDEPENDENT_API_LIVE=1 npm run verify:install`，在临时目录中从同源安装包装上工具并验收。场景不是远程安装或发布。
- 审批记录是测试替身，计划预先写入验收脚本；本场景不测模型调用、AI 自主生成、企业 SIT/UAT 或真实人工审批。
