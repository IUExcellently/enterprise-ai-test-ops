# Spec Delta
## MODIFIED Requirements
### Requirement: 安装清单不触发安装时构建
产品的包清单 MUST NOT 声明会让 npm 在安装 Git 依赖时克隆后执行依赖安装或构建的配置，包括 `prepare`、`prepack`、`preinstall`、`install`、`postinstall`、`build` 脚本和 `workspaces` 字段；仓库根目录 MUST NOT 存在会触发本地编译的 `binding.gyp`。包清单中 `bin`、`main`、`exports`、`types` 引用的每个文件 MUST 存在且被发布文件白名单覆盖。运行时依赖 MUST NOT 使用 Git、本地路径或 tarball 地址，且 MUST 使用精确版本号（不允许 `^`、`~`、范围或标签）。项目 SHALL 提供安装清单检查并纳入统一验证命令，违反任一规则 MUST 使检查失败并指明规则。
#### Scenario: 误加 prepare 脚本
- **WHEN** 有人在包清单中加回 `prepare` 脚本
- **THEN** 安装清单检查以非零退出码结束，并说明该脚本会让 Git 安装触发开发依赖安装与构建
#### Scenario: 命令入口指向未发布的文件
- **WHEN** `bin` 指向的文件不存在或不在发布文件白名单内
- **THEN** 安装清单检查以非零退出码结束，并指明该入口
#### Scenario: 运行时依赖使用版本范围
- **WHEN** 某个运行时依赖的版本写为 `^8.20.0`
- **THEN** 安装清单检查以非零退出码结束，并指明该依赖必须使用精确版本号
### Requirement: 预构建产物可直接安装
产品 SHALL 支持两种无需编译的安装方式：从 Git 仓库地址（含指定 Commit）安装，以及从本地预构建 tarball 安装。两种方式安装时 MUST NOT 编译 TypeScript、MUST NOT 安装开发依赖，且 MUST NOT 依赖开发者本地的 `node_modules`、npm 缓存、全局构建工具或当前工作目录。包清单中声明的运行时依赖 MUST 由 npm 在安装时自动安装，安装后的依赖目录 MUST 恰好包含运行时依赖闭包，MUST NOT 包含任何开发依赖。安装后 `testops --version`、`testops --help` 和 `testops validate` MUST 可运行，随包分发的 Schema 文件 MUST 可在安装目录中直接读取。安装产物 MUST 包含可运行的构建产物、Schema 文件、`LICENSE`、`README.md`，MUST NOT 包含测试文件、源码、测试夹具、OpenSpec 产出物和示例应用。
项目 SHALL 提供安装冒烟验证，在隔离的临时环境（临时 npm 前缀、只预置了运行时依赖闭包的临时缓存、离线模式、最小化的 `PATH`）中执行上述安装，并验证重复安装、安装失败处理和对用户环境无侵入。预置运行时依赖缓存是验证中唯一允许的网络访问；预置失败时验证 MUST 报告失败，MUST NOT 跳过。验证结束后 MUST 删除全部临时目录。
#### Scenario: Git 安装不需要开发依赖
- **WHEN** 在只预置了运行时依赖闭包的临时缓存中，以离线模式从本地 Git 仓库地址安装
- **THEN** 安装成功，`testops --version` 输出正确版本，安装目录的依赖恰好是运行时依赖闭包，没有任何开发依赖
#### Scenario: 指定 Commit 安装
- **WHEN** 使用带 Commit SHA 的 Git 地址安装
- **THEN** 安装的版本对应该 Commit，命令可运行
#### Scenario: 本地 tarball 安装
- **WHEN** 对仓库执行打包得到 tarball，再在另一个隔离前缀中从该 tarball 安装
- **THEN** tarball 的文件清单只包含允许发布的文件，记录其 SHA-256，安装后命令可运行
#### Scenario: 安装后校验资产
- **WHEN** 在安装后的隔离环境中，对一个合法资产目录和一个非法资产目录分别运行 `testops validate --json`
- **THEN** 前者退出码为 0、后者为 1，两者的标准输出都是可解析的 JSON
#### Scenario: 安装后读取 Schema
- **WHEN** 读取安装目录中的 Schema 文件
- **THEN** 每个文件都可解析，且 `$id` 与文件对应的资产种类一致
#### Scenario: 重复安装
- **WHEN** 在同一前缀中连续安装两次
- **THEN** 两次都成功，前缀中只有一份产品包，命令可运行
#### Scenario: 安装失败
- **WHEN** 从不存在的 Git 地址或损坏的 tarball 安装
- **THEN** 安装以非零退出码结束，前缀中不残留 `testops` 命令和产品包目录
#### Scenario: 对用户环境无侵入
- **WHEN** 在一个模拟的业务项目目录中执行上述全局安装
- **THEN** 该业务项目目录的文件列表和内容、用户真实的全局 npm 前缀、用户级 npm 配置文件在安装前后完全一致
