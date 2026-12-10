# 0.1.0-alpha.1 Linux 同源验证（2026-12-10）

## 输入与两条独立分发路径

- 来源：真实 HTTPS 从公开仓库获取，固定 Git 提交 `6fb2fe42a168248144ca1aea81c4b8a7e50dab17`。不上传本地包或源码；不读取真实用户用例或凭证。
- Debian GNU/Linux 13（trixie）、x86_64，在独立 checkout 用 `npm pack --offline --ignore-scripts` 重建准确的 78 文件包 `ai-testops-0.1.0-alpha.1.tgz`。SHA-256 `9a20f0001b799022dfe85e3bec4ab6dc3dd01698fdb77f8fb0430cf7207035da` 与已交付 macOS alpha 包相同，两个安装矩阵生成的 SHA 也相同。
- **真实远程源码渠道**：在另一个独立消费者前缀，以空 npm 缓存、无交互式 Git 凭证，`npm install --ignore-scripts` 安装 GitHub codeload 的上述固定提交 HTTPS 归档。npm 记录 GET 200、cache miss；Node 24 的消费者入口返回版本 `0.1.0-alpha.1`，init 与 core doctor 均成功。这不是正式制品渠道，不把 GitHub 源归档与 npm 发布包视为同一文件。
- **准确 npm 包消费**：从全新 npm 缓存、空消费者前缀分别安装上述准确 tarball。Node 22 实际重复安装两次；Node 24 额外验证接入预演不写盘、apply 回读与再次 apply 的 init 变更列表为空、Skill 状态 present。两者 core doctor 都返回 ok；这些不是模型调用或浏览器可执行的证明。
- 两个消费者安装后核查实际闭包：`ajv@8.20.0`、`ajv-formats@3.0.1`、`fast-deep-equal@3.1.3`、`fast-uri@3.1.9`、`json-schema-traverse@1.0.0`、`require-from-string@2.0.2`、`yaml@2.9.1`，无其他生产依赖。

| Node / npm | 固定提交 CI=true npm run verify | npm run verify:install |
|---|---|---|
| 22.24.0 / 10.9.9 | 8/8；38 个文件，465 项通过、2 项 opt-in 浏览器测试跳过 | 10/10 |
| 24.22.3 / 11.21.3 | 8/8；38 个文件，465 项通过、2 项 opt-in 浏览器测试跳过 | 10/10 |

## Linux 浏览器验证未通过

独立安装固定 Playwright 1.65.2，使用产品消费者 CLI 运行受信的仓库 UI 合成示例；仅绑定 127.0.0.1。系统 Chromium 的启动器存在，但真正可执行文件缺失，正常轮 6 项均记录 Error，执行 CLI 返回非零。没有产生可以宣称正常、遮挡或恢复成功的对照。随后把官方 headless Chromium 安装范围限定于独立临时目录，匹配的 Chrome Headless Shell 159.0.8154.6（Playwright build v1255）下载地址返回 HTTP 403；未改全局依赖、未关闭系统安全检查，不将两项跳过折算为通过。需在预装匹配浏览器或获准其制品源的 Linux 工作机复验。

## 不可继承的范围

此处不验证新 tarball 的正式远端托管，不证明 Windows、Linux 真机 UI、宿主新会话自动选择或业务 SIT。Windows 旧 R3 矩阵不能沿用；本轮未启动用户的 Windows 虚拟机。版本、生产代码或实际包字节有变化时需以新提交和新摘要复验。

## 0.1.0-alpha.2 独立复验：Debian 13 x86_64（2026-12-10）

本节不沿用 alpha.1 得分。通过公开 Git HTTPS 获取提交 `99c69b6a0f806809069a85d53e01b45bf3fe7b82`，按固定提交的已跟踪产物执行 `npm pack --offline --ignore-scripts`。所得 79 文件安装包 SHA-256 为 `67765894ae5edf7741c7777ab6d5f06a505b94bf7f5660e1009c54088011d3d5`，与 Mac 候选包相同。

| 独立环境 | 严格验证（CI=true npm run verify） | 安装验证（npm run verify:install） | 消费者实装与回退 |
| --- | --- | --- | --- |
| Node 22.24.0 / npm 10.9.9，Node 官方摘要校验成功 | 8/8；40 个测试文件，471 通过，2 跳过 | 10/10；打包摘要与上面一致 | 同一临时消费者前缀和项目依次实装 alpha.1 → alpha.2 → alpha.1，三次 setup --apply、core doctor 均成功 |
| Node 24.22.3 / npm 11.21.3 | 8/8；40 个测试文件，471 通过，2 跳过 | 10/10；打包摘要与上面一致 | 另一组独立空缓存、消费者前缀和项目；相同三次实装、setup 及诊断均成功 |

- 两套环境回退后，项目内 Codex Skill 字节摘要均与原 alpha.1 的 Skill 一致；这是安装文件验证，不是宿主模型发现或调用证明。
- 实际 npm 消费者闭包：ajv@8.20.0、ajv-formats@3.0.1、yaml@2.9.1、fast-deep-equal@3.1.3、fast-uri@3.1.9、json-schema-traverse@1.0.0、require-from-string@2.0.2。
- Node 24 另用独立空缓存通过 GitHub codeload HTTPS 安装上述完整提交，首次 GET 200（cache miss），安装后 setup、core doctor 通过。此项验证固定提交的远程**源码渠道**；没有验证远程预构建 tgz 渠道。
- Linux 浏览器未通过验收：系统启动器缺少 /usr/lib/chromium/chromium；Playwright 1.65.2 从官方 CDN 获取匹配的 Chrome Headless Shell v1255 返回 HTTP 403。没有绕过下载限制，未将跳过或无法启动计作通过。本轮未启动 Windows，也未发布。
