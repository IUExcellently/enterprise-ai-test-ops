# adapters：执行与存储适配层
放置测试执行引擎和存储的适配器，例如 Playwright（Web、API）、后续的 Appium（移动端），以及文件系统资产来源（`fs-asset-source/`，ADR-0004 预留的存储适配器）。
依赖规则：
- 允许依赖 `src/core`、`src/shared`。
- 禁止依赖 `src/interfaces`、`src/integrations`。
- 每个引擎或存储一个子目录，互不依赖。
当前状态：
- `fs-asset-source/`：只读扫描资产目录，实现核心层的资产来源端口。
- 执行引擎尚无实现，后续 Change 填充。
