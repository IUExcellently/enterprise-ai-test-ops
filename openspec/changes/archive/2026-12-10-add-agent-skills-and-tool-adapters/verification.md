# 验证记录

## 真实 Codex 技能发现

- 从 npm tarball 在隔离前缀安装，临时项目：安装前 `missing`（退出 1）、预演为 `planned` 且不写入、实际为 `installed`、重复安装为 `present`。
- 本机 Codex app-server 的标准技能列表，安装前 0 个命名匹配，安装后 1 个，路径属于临时项目、启用。独立空白 Codex 配置，无模型调用；不把发现等同于实际模型使用。
- 未修改真实项目或用户全局配置，未声明其他三个工具已适配。


## Astra 按已安装 Skill 实测

- 在仓库之外的独立试用项目，只提供原始合成需求及已检查的可信脚本映射；由指定 Astra 子代理读取已安装 Skill 并新建 8 份草案（1 需求、4 验收标准、3 用例）。未复用上一轮资产，未改脚本或填审批。
- 实际 `testops validate` 通过：8 个文档、7/7 引用、无告警。正常两视口共 6 Passed；受控遮挡 4 Passed、2 Failed，均为 本机真实 Chromium 测试，对应同一保存按钮用例与两个配置，并生成候选缺陷及证据引用。
- 1 字符下界未有可信脚本覆盖，明确列为缺口；不将缺口、探索运行或合成台账视为人工验收。
- macOS 本机 Codex 技能发现与指定 Astra 按 Skill 调用是两项独立证据；尚未测试 Codex 自己在任意新会话中的自动选择，也未验证全新脚本生成或其他工具。

## 四工具本地安装与发现（2026-12-10）

所有目标均为独立临时项目；未向用户真实项目或全局安装 Skill。适配器 10/10 项测试覆盖四种项目目录的预演、安装、原样卸载、不接管同内容但未标记的文件、拒绝删除已修改文件，以及已有 Codex 符号链接与拒绝覆盖用例。卸载需明确指定 `skills uninstall --tool <tool> --project <dir> --apply`；不带 --apply 只预览。早期无标记安装不会被自动接管或移除。项目目录不应有其他进程并发修改安装目标。

| 工具 | 项目目录 | 实际发现证据 | 实际模型调用 |
| --- | --- | --- | --- |
| Codex | .agents/skills | 见前述 app-server 安装前后对照 | 指定 Astra 按 Skill 执行；不等于自动路由 |
| Claude Code | .claude/skills | 空白 HOME、禁网、仅项目设置，`--input-format stream-json --output-format stream-json` 初始化协议返回 commands，安装前无匹配，安装后唯一匹配，退出码均为 0 | 未调用 |
| Qoder CLI 1.0.46 | .qoder/skills | 空白 HOME、禁网，`qodercli skills list` 安装前无技能，安装后唯一同名、Enabled 且绝对路径正确 | 未调用 |
| Kiro CLI | .kiro/skills | 文件安装和字节核验通过，禁网空白 HOME 运行 /help 被未登录阻止（退出 1）；未证明运行时发现 | 未调用 |

工具项目目录依据：[Claude Code](https://code.claude.com/docs/en/skills)、[Kiro](https://kiro.dev/docs/skills/)、[Qoder](https://docs.qoder.com/extensions/skills)。安装、工具发现、实际模型调用为三个不同层级。其他工具的真实调用未验证，不据此归档或承诺全工具等价。未使用现有登录态、API 密钥或远端模型。


## 0.1.0-alpha.1 项目级适配增量

同一 macOS alpha 包在独立项目验证四种落盘和状态、Codex 卸载预演及撤销后重装；独立 Codex app-server 发现项目 Skill。本轮没有启动模型。定向测试覆盖未改旧包升级、已改文件保留及无管理收据不接管。无摘要的旧收据若字节与当前包不同，须使用原版本验证、卸载，不自动接管。

Claude Code 与 Qoder 的发现是历史证据，本轮只重新证明项目安装；Kiro 尚需要在独立工作区登录后核实发现。是否在真实会话主动识别任务、加载 Skill 以及由此执行的报告分别记录，不以目录存在或指定 Astra 代替。


## alpha.2：Qoder 成为首个有限范围完整验证的宿主

[新会话主动调用记录](qoder-natural-language-alpha2.md)取代以上历史表格中 Qoder 的“未调用”，不改变其他宿主状态。制品 SHA-256：`67765894ae5edf7741c7777ab6d5f06a505b94bf7f5660e1009c54088011d3d5`。独立补测未启动模型，也未使用任何真实项目或配置。使用旧、新制品分别安装的 CLI，在三个空临时项目以 `--tool qoder` 执行：

| 项目初始状态 | 操作 | 结果 |
| --- | --- | --- |
| alpha.1 所有权标记完整、内容未改 | alpha.2 安装预演、安装、卸载预演、显式卸载 | 依次返回 upgrade-planned、upgraded、removal-planned、removed；安装预演前后摘要一致，卸载预演后文件尚在、应用后文件不存在 |
| 用户改过旧 Skill | 安装与卸载各执行预演及应用 | 四次均拒绝，文件摘要保持一致 |
| 无标记、与新 Skill 字节相同 | 同上 | 安装仅报 present，不接管；卸载拒绝，文件摘要保持一致 |

宿主主动调用、测试报告及证据来自独立模型试点，不是上述 CLI 预演的推论。当前只支持 Qoder 1.0.46 在已验证的 macOS arm64 合成项目上使用现有可信流程；不同平台、工具或任意新项目不能直接继承。


### v0.1 工程验证与独立待验项

冻结 alpha.2 已运行 macOS Node 22 和 24 的统一验证与 Node 22 安装验证，见 [版本化制品记录](../../prepare-v0-1-versioned-distribution/verification.md)。Qoder 的新会话和目标组合有真实回执，其它宿主以预览交付，尚欠的模型调用没有标为通过。v0.2 将另以陌生项目检查自主生成，不能借用本轮已有脚本的证据。
