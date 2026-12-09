# integrations：外部集成层

放置外部平台适配器，例如 Multica、飞书、Figma、GitLab、Jenkins。外部平台不得成为核心能力的强制依赖。

依赖规则：

- 允许依赖 `src/core`、`src/shared`。
- 禁止依赖 `src/interfaces`、`src/adapters`。
- 具体平台的 SDK 只能出现在本层。

当前状态：尚无实现，后续 Change 填充。
