## 1. 通用工作流

- [x] 1.1 编写并校验可移植 Skill；覆盖已有资产、需求草案、可信目标和风险边界。

## 2. 安装与适配（等待安装生命周期依赖）

- [x] 2.1 按版本限定支持范围：Codex 记录安装、原生发现与隔离新会话阻塞；不计自然语言端到端通过。
- [x] 2.2a Qoder：alpha.2 独立新会话主动识别、实际调用、测试报告和证据核验；项目升级、保护和卸载。
- [x] 2.2b Claude Code、Kiro 逐项发布适配预览等级；明确实际模型调用未验证，Kiro 原生发现仍待单验。其他宿主的主动调用由后续验证独立处理。

## 3. 验证与收尾

- [x] 3.1 运行 `npm run verify`、`openspec-cn validate add-agent-skills-and-tool-adapters --strict`，适用时验证安装；在 `verification.md` 记录真实运行/未验证项。
- [x] 3.2 同步路线图与 CHANGELOG，达到适配验收后再归档。
