# 验证记录：add-cli-and-install-lifecycle（首切片）

- 仓库编译入口：Mac arm64、Node.js 22.22.3，`init --dry-run` 无写入；实际初始化创建 5 项；再次调用 0 项改动。未初始化的 `doctor` 返回缺失；核心诊断通过；Web 配置缺 Playwright 时返回缺失，浏览器未启动明确标未知；错误参数退出码 2。
- 打包、隔离并离线安装核心产物后，同样使用真正安装的 `testops init` 和 `testops doctor`。预演无文件写入，实际创建 5 项，再次调用 0 项改动，核心诊断通过；业务 `package.json` 的 SHA-256 前后一致。
- macOS 的 `/tmp` 是链接。已安装 CLI 对这个别名按设计拒绝，用临时目录的规范绝对路径复核通过。没有放宽任何链接路径校验。
- 新增定向测试 4 项通过，编译、类型检查、lint、OpenSpec 严格校验通过。此条为首切片记录；发布候选已补专用安装前缀的升级、修复、回滚及卸载。


## 不依赖 SSH 凭证的 HTTPS 安装

Mac 中从当前完整工作树做隔离 Git 快照，以仅监听 127.0.0.1 的 bare Git HTTPS 服务提供该快照。服务的临时 CA 由隔离 Git 进程明确配置；没有关闭证书验证。清空 HOME、禁用系统/全局 Git 配置和凭证帮助程序，并将 SSH 与交互询问关闭。安装依赖使用预热的隔离缓存。实际 `npm install git+https://127.0.0.1:…/candidate.git#<sha>` 通过，服务观察到 `info/refs` 请求，已安装的 `testops --version` 为 0.0.0，`lifecycle --help` 通过。此结果验证 HTTPS 传输及无 SSH 安装路径，不等于已将当前候选推送到远程。

## R3 Windows 实机复测

Windows 11 ARM64 上，Node 22 和 Node 24 的全仓验收各 448 项通过、4 项条件跳过，隔离安装各 10/10。两套安装测试中得到的候选包 SHA-256 均为 `c4c016c3a354e1d0a8884fce5be0febc7b464e1e0449746383fc030c84cf3dac`，与已交付本地试用包相同。Windows 使用系统 tar 和官方 Node 附带的 npm CLI，生命周期不通过 shell 或 npm.cmd 拼接命令。未改系统全局安装配置。
