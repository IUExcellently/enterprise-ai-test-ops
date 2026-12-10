## Codex 项目级适配（首阶段）

设计补充：新增公开项目级 `testops skills install|status --tool codex --project <dir> [--json]`，仅 install 支持 `--dry-run`；不安装全局工具、不改第三方配置。受管文件只有 `.agents/skills/testops-web-sit/SKILL.md`，已存在且完全相同返回 present，不接管不明目录、不覆盖冲突。

2026-12-10，macOS arm64：build:dist、lint、两项聚合单测通过。以 `npm pack --offline --ignore-scripts` 生成临时包，验证其中恰有一份 Skill，安全提取后从该包运行 bin；依赖由本机已安装的 node_modules 提供。独立临时项目：status=missing(1)、预演=planned(0)、安装=installed(0)、再次安装=present(0)、status=present(0)。安装文本当次 SHA-256 为 `823d125773f8b92ef90857992a6e007189be62f43e2d29cd67aecbef04df46b5`。

上述结果只证实交付和本地文件放置，不证明 Codex 实际发现、模型调用、卸载或其他工具适配；这些原任务保持未完成。未访问真实业务项目的 .agents 或用户全局配置。
