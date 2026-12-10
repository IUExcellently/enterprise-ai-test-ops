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
