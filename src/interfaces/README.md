# interfaces：接入层

放置面向使用者的入口：CLI（`cli/`），后续可能增加 MCP Server、HTTP API。接入层只负责参数解析、输出格式和退出码，不承载业务逻辑。

依赖规则：

- 允许依赖 `src/core`、`src/adapters`、`src/integrations`、`src/shared`。
- 其他层禁止依赖本层。
