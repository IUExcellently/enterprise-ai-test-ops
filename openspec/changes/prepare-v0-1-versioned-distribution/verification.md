# 渠道验证（分版本记账）

## 已公开开发基线，不是 alpha 或 RC

macOS arm64，Node 22.22.3／npm 10.9.8。使用新 HOME、空 npm 缓存、独立前缀、无 Git 用户或系统配置，Git 协议仅允许 HTTPS。指定 GitHub 提交 `55cc7a45c412737de77c72975987b9ce489e43e6`；npm 日志显示 GitHub codeload HTTPS 200，npm registry 从空缓存下载 7 个运行时依赖。npm 内部曾打印 Git 依赖 SSH 显示名的完整性警告，实际网络获取为上述 HTTPS（SSH 被禁用）。`testops --version` 返回 `0.0.0`；init 预演、init 写入和 core doctor 均通过。网络重跑中，独立 curl 到 codeload 有一次连接失败，未计成功。

此记录仅证明现有公开开发基线的获取和 CLI 启动；新的最终候选包没有获准的远程制品渠道，远程安装仍未验证。
