# adapters：执行适配层

放置测试执行引擎的适配器，例如 Playwright（Web、API）、后续的 Appium（移动端）。

依赖规则：

- 允许依赖 `src/core`、`src/shared`。
- 禁止依赖 `src/interfaces`、`src/integrations`。
- 每个引擎一个子目录，互不依赖。

当前状态：尚无实现，后续 Change 填充。
