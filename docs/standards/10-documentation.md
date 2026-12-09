# 文档规范

## 文档规范

- 文档默认使用中文；代码标识符、协议字段、命令保留英文。
- 文档分三类：面向用户（`README.md`、快速开始、安装、使用、配置、FAQ）、面向贡献者（`docs/standards/`、`docs/adr/`、`AGENTS.md`）、面向规范流程（`openspec/`）。
- 同一内容只在一处维护，其他地方链接过去。`AGENTS.md` 和 `openspec/config.yaml` 只放摘要和链接。
- 文档只描述已经实现并验证的能力；规划中的能力必须明确标注为"计划中"，不得写成已可用。
- 文档中的命令必须能按原样运行；示例输出来自真实执行。
- 重要决策写成 ADR（模板见 `docs/adr/template.md`），ADR 一旦 Accepted 不再修改正文，变更决策时新建 ADR 并把旧 ADR 标为 Superseded。
- 路线图 `docs/roadmap.md` 的状态必须与 OpenSpec 实际状态一致，由 `npm run check:governance` 检查。
