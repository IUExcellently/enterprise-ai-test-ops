# 渠道验证（分版本记账）

## 已公开开发基线，不是 alpha 或 RC

macOS arm64，Node 22.22.3／npm 10.9.8。使用新 HOME、空 npm 缓存、独立前缀、无 Git 用户或系统配置，Git 协议仅允许 HTTPS。指定 GitHub 提交 `55cc7a45c412737de77c72975987b9ce489e43e6`；npm 日志显示 GitHub codeload HTTPS 200，npm registry 从空缓存下载 7 个运行时依赖。npm 内部曾打印 Git 依赖 SSH 显示名的完整性警告，实际网络获取为上述 HTTPS（SSH 被禁用）。`testops --version` 返回 `0.0.0`；init 预演、init 写入和 core doctor 均通过。网络重跑中，独立 curl 到 codeload 有一次连接失败，未计成功。

此记录仅证明现有公开开发基线的获取和 CLI 启动；新的最终候选包没有获准的远程制品渠道，远程安装仍未验证。

## 0.1.0-alpha.1 制作工具续验

Mac 重连后，维护者脚本从 Git 提交 `6fb2fe42a168248144ca1aea81c4b8a7e50dab17` 重新制作包，SHA-256 为 `9a20f0001b799022dfe85e3bec4ab6dc3dd01698fdb77f8fb0430cf7207035da`，与独立合成试点包逐字节一致。清单包含 78 个包文件和 7 项运行时依赖的锁定版本、许可证及完整性值。独立运行 `shasum -a 256 -c SHA256SUMS` 通过；对同一输出目录重复制作明确拒绝，现有三个制品文件的摘要不变。本地制品未上传、未发布，不构成正式渠道或跨平台验收。

## alpha.1 从公开 GitHub 提交冷安装

在 macOS arm64，Node 22.22.3 使用新 HOME、空 npm 缓存、独立前缀、空 npm 用户/全局配置，禁用 SSH 并固定公开 Git 提交 `6fb2fe42a168248144ca1aea81c4b8a7e50dab17`。npm 日志记录 codeload HTTPS 200（cache miss）；CLI 版本为 `0.1.0-alpha.1`。安装目录的 78 个包文件逐个与本地同版本、已核验 SHA-256 的 tarball 比较，字节完全相同。消费者实装无开发依赖，运行闭包含 ajv 8.20.0、ajv-formats 3.0.1、fast-deep-equal 3.1.3、fast-uri 3.1.9、json-schema-traverse 1.0.0、require-from-string 2.0.2、yaml 2.9.1。core setup 预演不落盘、显式安装及 doctor 通过。npm 打印的 Git 依赖 SSH 显示名不代表传输走 SSH，实际取包走 HTTPS。

这证明已公开的 alpha.1 可通过固定提交的开发安装渠道远程复现。GitHub codeload 源码归档不是预构建发行包；下载已发布 tarball、直接核对其 SHA-256 的正式渠道验收仍待授权和执行。不推送、不发布。

用上述远程实际安装的产品，在独立项目另安装 Playwright 1.65.2，并使用已安装的 Chromium 实跑本机合成事项表单：桌面、窄屏两个配置各 3 条。正常 6/6、门禁通过；加入测试用遮挡后 4/6、门禁拦截，2 条候选来自同一遮挡的两个配置。策略用合成审批替身，不是业务签字。本记录不含浏览器从空缓存下载证明。


## alpha.2 的当前制品证据，不继承 alpha.1

- 制品来源 `99c69b6a0f806809069a85d53e01b45bf3fe7b82`；`ai-testops-0.1.0-alpha.2.tgz` SHA-256：`67765894ae5edf7741c7777ab6d5f06a505b94bf7f5660e1009c54088011d3d5`，79 个文件。独立安装验证实际生成相同摘要；闭包逐名逐版本与7个锁定运行依赖匹配。
- macOS arm64 27.2：Node 22.22.3 和 24.24.0 的完整验证各 473 项通过，含真实 Chromium 合成计划。Node 22 增强安装验收 10/10：真实安装包内样例、接入预演/应用、幂等、用户配置保护，无需源码工作树。Node 24 严格构建文件对齐通过。
- 同一制品实际做 `alpha.1 → alpha.2 → alpha.1` 的专用前缀升级回滚；另验证项目技能升级，预演不改旧文件，应用后 Skill 等于新包内容，用户文件保留。
- 同一制品真实 Chromium 跑独立合成表单，桌面及窄屏三轮结果：正常 6/6 放行，加入遮挡后 4/6 并拦截，恢复 6/6 放行。该策略为合成试点，不是业务验收。三轮 22 份证据实际字节和摘要一致，生成四种报告均不改写原始运行文件。
- 当前 alpha.2 未在 Linux、Windows 或获授权正式 HTTPS 制品渠道验证，未发布。alpha.1 的远程和 Debian 实测不得继承。
