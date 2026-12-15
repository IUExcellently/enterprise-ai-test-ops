# 六主线验证

详见[本轮实际完成等级与验收边界](../../../docs/alpha5-six-track-checkpoint.md)。未完成的正式验证保留为未完成，不以工程运行替代。

- 本轮独立 HTTP、缓存与工作器证据级别见 `docs/alpha5-independent-http-checkpoint.md`；严格校验通过，未执行新正式运行。

- 新增接线、工程测试及剩余准入见 `docs/alpha5-https-browser-host-checkpoint.md`；严格校验通过，无新增正式 Run。

- 2026-12-15：`api-dataset` 的外部表格预审产生 `readWorkflowProjection`，绑定原件、格式、工作表及输出摘要；原表物理行由 `rowMap` 映射，消费端的 JSON 数据行序号不等于物理行。专项 10 项通过；CSV/XLSX 各两次真实回环 GET，同一独立预期均检出一条通过和一条失败。这是普通功能工程验证，不包含外部环境、写入或正式 Run。
