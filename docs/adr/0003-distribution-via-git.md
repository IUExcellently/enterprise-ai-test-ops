# ADR-0003: 分阶段双渠道分发（当前预构建产物入库，正式以预构建 tarball 为主）

- 状态：Accepted
- 日期：2026-12-08

## 背景

用户确认暂不发布到 npm registry，当前使用公网 Git 仓库地址分发。安装体验是核心能力，需要从第一个版本起验证安装路径。

最初的方案是"Git 安装时由 `prepare` 脚本自动构建"。实施中在本机（npm 10.9.3、pacote 19.0.1）复现了它不可行：执行 `npm install -g git+<地址>` 时，pacote 会在克隆目录中再运行一次 `npm install` 来准备依赖，但父进程的 `global=true` 通过 `npm_config_global` 环境变量传给了这次子安装，开发依赖没有安装到克隆目录，`prepare` 中的 `tsc` 找不到。用只含一个开发依赖的最小包同样复现。

pacote 源码（`lib/git.js` 的 `#prepareDir`）显示，只要包清单含 `workspaces`，或含 `prepare`、`prepack`、`preinstall`、`install`、`postinstall`、`build` 任一脚本，Git 安装就会触发这一准备过程。

## 决策

采用分阶段双渠道分发。

**渠道 A：预构建产物入库（当前阶段的开发与 Git 安装渠道）**

- `dist/` 作为自动生成的构建产物提交到仓库。TypeScript 源码是唯一事实来源，禁止人工修改 `dist/`。
- 包清单不声明上述任何会触发准备过程的脚本或字段。构建命令因此命名为 `build:dist`，不能叫 `build`。Git 安装只是"克隆、按 `files` 打包、解包"，不编译 TypeScript，也不安装开发依赖。
- 安装方式：`npm install -g git+https://<仓库地址>`，可用 `#<commit>` 或 `#<tag>` 固定版本。
- 保证机制：
  - `npm run check:dist` 在临时目录中重新构建，并与入库产物逐字节比较，在 CI 中还会检查 Git 状态。
  - `npm run check:package` 禁止会触发准备过程的配置，并校验各入口文件确实被发布。
  - 两者都纳入 `npm run verify`，并且不提供跳过选项。

**渠道 D：预构建 tarball（正式产品的主要分发渠道）**

由后续的 `add-enterprise-and-offline-distribution` Change 实现，要求包括：
- CI 自动构建，通过测试和质量门禁后，生成 npm tarball 和发布清单。
- 计算 SHA-256，发布到 GitHub Release 或企业内部制品仓库。
- 附第三方依赖与许可证声明。
- 支持版本固定、升级、回滚、安装验证和离线安装。

渠道 A 不是长期唯一的正式分发方式。渠道 D 交付后，渠道 A 保留为开发与快速试用渠道。

本 Change 只在本地验证 `npm pack` 生成 tarball，以及从本地 tarball 安装这条链路，不做正式发布。

## 备选方案

- **保留 `prepare`，依赖 npm 在 Git 安装时构建**：已被上述事实否定。
- **运行时代码改为 JavaScript + JSDoc，彻底不需要构建**：领域模型变复杂后，可读性和开发效率会明显下降。用户已明确不采用。
- **在 `prepare` 中检测并绕过 npm 的环境变量继承**：依赖 npm 的内部行为，npm 升级后可能失效。用户已明确不采用。
- **只做渠道 D**：需要发布流程和远程权限，当前无法完成，在那之前 Git 安装路径将完全不可用。
- **发布到 npm registry**：用户已明确暂不采用。

## 取舍与后果

- **好处**：
  - Git 安装不需要编译和开发依赖，安装速度快。
  - 当前没有运行时依赖，安装时也不需要访问 npm registry。
  - 正式渠道的演进方向明确。
- **代价**：
  - 提交历史中包含构建产物。
  - 开发者修改源码后必须运行 `npm run build:dist`，遗漏时 `npm run verify` 会失败。
  - TypeScript 必须精确锁定版本，以保证产物可重复。
- **安装场景必须分别声明**：
  - "无需编译""无需开发依赖"两项，在 Git 安装和本地 tarball 安装中都已验证。
  - "企业内网""完全离线"两项，只说明当前的核心包可以安装。后续引入 Playwright 等运行时依赖、浏览器二进制和系统依赖后，必须在渠道 D 的 Change 中重新设计并验证，在那之前不声明具备这两项能力。
- **重新评估条件**：渠道 D 交付后，重新决定渠道 A 是否继续把 `dist/` 保留在主分支，还是改为只在发布标签上提供。
