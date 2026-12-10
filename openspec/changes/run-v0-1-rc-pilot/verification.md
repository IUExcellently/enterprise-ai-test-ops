# 2026-12-10 · 独立 RC 试点（不是发布授权）

工作树基于 3d5cb28，有未提交并行开发；实际被测包为 ai-testops 0.0.0，SHA-256 `148c3f4549221a69207d1b5ba3a4511fdef246daf62db7df0993b32347ae474b`。后续改动与其他 tarball 不继承本报告。原始报告与截图留在本机私有临时目录，未上传。

## 方法
- npm pack --ignore-scripts 之后，在两个原本无 node_modules 的非仓库前缀各执行 npm install --offline --ignore-scripts --prefix，安装同一 tarball 及 @playwright/test@1.65.2，各 11 包；使用既有缓存，未全局安装、未通过远程 Git。独立事项登记应用与项目自己的测试均为合成，无真实目标，HTTP 服务只绑定 127.0.0.1 的临时端口。
- 通过安装前缀内 node_modules/.bin/testops 执行 init、doctor、skills install/status、draft、trace、run、validate、report、gate。init 仅报告新建 .testops 树；与原始夹具比较，应用、需求简述及 Playwright 配置摘要均未变。Web doctor 报告 runtime/project/manifest ready、browser-launch unknown（只读不试启动），故其整体 ok=false；随后真实浏览器执行补足证据。Node 24 core doctor 为 ready。
- Codex CLI 0.142.5 app-server 在临时 HOME 和 CODEX_HOME 上通过 skills/list 返回该项目内恰好一个启用的 testops-web-sit。仅证实真实工具发现，不等于模型采用或实际执行技能。
- 输入固定结构化 outline：1 条需求、4 条验收、3 条草案用例；trace 明确报告单字符下界缺测试。保留原始草案，仅在副本把 3 个 case 映射到项目自有受信脚本标题标签与入口；不运行文档里的代码，不更改草案审核状态。实际覆盖正常保存、空白/12/13 字符、保存按钮遮挡。没有宣称 4 条验收全覆盖；不是任意文件转脚本的证明。
- Node 22.22.3/npm 10.9.8、Node 24.23.0/npm 11.21.3；macOS 27.2 arm64，Chromium 159.0.8154.6、Playwright 1.65.2；桌面 1440×900 与窄屏 390×844。

| 模式/轮次 | 运行 ID | Passed/Failed | gate |
|---|---|---|---|
| Node22 草案正常 | run-01m9ewdx9f488s5s5nnhch41kz | 6/0 | blocked |
| Node22 草案注入底栏 | run-01m9ewe1emp167q1r8gg8kh68p | 4/2 | blocked |
| Node22 草案恢复 | run-01m9ewe79f85xk3mefd9h3j9jp | 6/0 | blocked |
| Node24 独立重装正常 | run-01m9eweexwr15q6ewf6w4qya8c | 6/0 | blocked |
| Node22 虚构规则测试替身：注入 | run-01m9ewgjvgd2vmsmxpxn6xy51n | 4/2 | blocked |
| Node22 同一虚构规则测试替身：恢复 | run-01m9ewgrgzbfv2sce351nsh933 | 6/0 | passed |

每个已执行轮次 Error=0。健康草案门禁仍拒绝：不是正式运行、未批准、未绑定策略。最后两行单独使用清晰标注为虚构的 QA 记录及仅限制 Failed=0 的策略，验证门禁状态机；不代表任何人员审批、产品质量策略或正式业务放行。

两视口分别形成一个缺陷候选，均映射 tc-save-reachability → ac-save-reachability → req-item-registration；记录预期 reachable、实际 occluded、尝试/配置与证据。无已确认根因或严重度，不将同因候选计算为两个唯一缺陷。另四项功能/边界控制持续通过。前四轮 validate/gate 及 HTML/JSON/Markdown/JUnit 只读报告前后对比，112 个文件逐件 SHA-256 完全一致；全部 28 份证据逐件比对实际附件字节数和 SHA-256，正常/注入/恢复/Node24 分别为 6/10/6/6。

## 发布仍不能宣布
以上独立 Chromium 事项登记试点未运行 Linux、Windows、Firefox、WebKit、真机或远程 CI；后续 Windows 原生平台验证独立记录在 [Windows 验证](windows-verification.md)，不可与上表浏览器结果合并。桌面/窄屏是同一浏览器的两个视口。未验证真实人员签署、实际模型调用、候选版本的远程 Git 安装、升级/回滚/卸载。全仓双 Node 验证由集成检查另行记录。依赖其他 Change 实际完成及最终制品重验，不能据此归档或发布。


## R3 同源跨平台验收

R3 验证源码快照 SHA-256 为 `bda107fc9a1c10e98ea16287dc945a54bf998b4a8a599eb58adaf91c1874d1b0`，包含受控制的合成夹具，不包含真实运行证据、密钥与安装缓存。候选 npm 包的 SHA-256 为 `c4c016c3a354e1d0a8884fce5be0febc7b464e1e0449746383fc030c84cf3dac`（77 个发布文件）。

| 平台 / Node | 统一验证 | 安装验证 | 备注 |
|---|---|---|---|
| macOS arm64 27.2 / 22.22.3 | 453 通过 | 10/10 | 实际 Chromium 的两个声明式计划测试已启用 |
| macOS arm64 27.2 / 24.24.0 | 453 通过 | 10/10 | 同上 |
| Debian 13 x86_64 / 22.24.0 | 451 通过、2 跳过 | 10/10 | 严格 CI；未启用可选 live-plan；59 个 dist 文件逐字节一致 |
| Debian 13 x86_64 / 24.22.3 | 451 通过、2 跳过 | 10/10 | 同上 |

R3 已修正 Windows 首轮发现的草案目录发布、非 POSIX 的测试退出契约、跨平台控制字符夹具和实际 worker 的无残留断言；两个启动真实子进程的测试仍保留断言，调整了低速虚拟机的测试预算。Windows 实测结果单独记录，不由其他系统替代。


## 0.1.0-alpha.1 独立合成复验（macOS ARM64）

预构建包 SHA-256 `9a20f0001b799022dfe85e3bec4ab6dc3dd01698fdb77f8fb0430cf7207035da`。从空前缀安装此本地包和固定 Playwright 1.65.2，复用独立合成事项夹具，不改实际业务项目。真实 Chromium 用桌面、窄屏实跑正常、遮挡及恢复：6/6、4/6、6/6，门禁分别 passed、blocked、passed；门禁策略使用明确标注的虚构审批替身，不是业务签字。遮挡两视口各生成一条候选，同源问题不计成两个独立缺陷。重新执行 validate、四种报告和 gate 后，27、35、27 个文件逐件摘要不变；另逐件核对 22 份实际证据的字节数和摘要。

专用前缀实际完成旧 `0.0.0` → 本包 `0.1.0-alpha.1` → 旧版回滚；项目实际完成 setup 预演/应用/重复运行，以及四种项目级 Skill 的安装检查。Codex 原生发现通过，无模型调用；没有使用用户真实配置或凭证。

本轮未证明新候选的 Linux/Windows、受权正式 HTTPS 制品安装、宿主主动选择或真实业务 SIT。旧版 R3 矩阵与此次单独记账。


## 第二次 alpha 的 Mac 试点

固定包摘要见[版本化分发验证](../prepare-v0-1-versioned-distribution/verification.md)。精确 alpha.2 包实跑独立合成表单：桌面及窄屏合计 6/6 → 4/6 并拦截 → 6/6，故障轮有两个配置级候选。证据容量报告的新字段与 22 份附件的实际大小一致；未部署容量硬限制或证据清理，不修改历史包与结论。Linux、Windows、官方宿主模型自动采用及实际制品远程分发仍为独立的 RC 门槛。

## 续验入口

- [Debian 同制品复验](cross-platform-alpha-verification.md)：Node 22/24 各通过严格统一验证与安装生命周期；无可用 Chromium，官方浏览器下载返回 403，此项未通过。
- [alpha.2 Qoder 新会话](../archive/2026-12-10-add-agent-skills-and-tool-adapters/qoder-natural-language-alpha2.md)：实际主动调用并产出合成测试、门禁和证据。只证明已有可信脚本闭环。

- [Windows ARM64 同制品复验](windows-alpha2-verification.md)：双 Node 可安装、Node 22 真实升级回滚通过；严格检查及实际浏览器未全过，虚拟机已恢复挂起。
