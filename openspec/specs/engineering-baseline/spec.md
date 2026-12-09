# engineering-baseline Specification

## Purpose
为 AI TestOps 提供统一、可在本地和 CI 中重复运行的工程验证入口，并从第一个版本起验证"从 Git 地址安装后即可运行"这条分发路径。

## Requirements

### Requirement: 统一验证命令

仓库 SHALL 提供单一的统一验证命令，依次执行类型检查、代码检查、单元测试、分层边界检查、依赖许可证检查、安装清单检查、构建产物一致性检查和规范完整性检查。任一步骤失败时，命令 MUST 以非零退出码结束，并在输出中指明失败的步骤名称。命令 MUST NOT 依赖网络（依赖已安装之后）或任何 AI 模型。

#### Scenario: 全部通过

- **WHEN** 维护者在依赖已安装的仓库中运行统一验证命令，且所有步骤都没有问题
- **THEN** 命令以退出码 0 结束，并列出每个已执行步骤及其结果

#### Scenario: 某一步失败

- **WHEN** 单元测试中有一个用例失败
- **THEN** 统一验证命令以非零退出码结束，输出中标明失败步骤为单元测试，且不会把该步骤报告为通过

### Requirement: 运行时版本约束

项目 SHALL 声明所支持的最低 Node.js 版本为 22.12.0。CLI 在低于该版本的 Node.js 上启动时 MUST 输出包含当前版本和最低要求版本的错误信息，并以非零退出码结束，而不是在运行中途出现难以理解的错误。

#### Scenario: 版本过低

- **WHEN** 用户在 Node.js 20 上运行 CLI
- **THEN** CLI 输出当前 Node.js 版本与最低要求 22.12.0，并以非零退出码结束

### Requirement: 分层边界受检查

源代码 SHALL 按层组织，且依赖方向 MUST 受自动检查约束：核心层 MUST NOT 依赖接入层、执行适配层和外部集成层；任何层 MUST NOT 依赖外部集成层之外的具体第三方平台 SDK 来实现核心逻辑。违反依赖方向的引用 MUST 使分层边界检查失败。

#### Scenario: 核心层引用接入层

- **WHEN** 核心层中的某个模块导入了 CLI 接入层的模块
- **THEN** 分层边界检查以非零退出码结束，并指明违规的源文件和被导入的模块

#### Scenario: 存在循环依赖

- **WHEN** 两个模块相互导入
- **THEN** 分层边界检查以非零退出码结束，并列出循环路径

### Requirement: 第三方依赖许可证策略

项目 SHALL 对所有会随产品分发的第三方依赖（包括传递依赖）执行许可证检查。许可证 MUST 属于允许清单（MIT、ISC、Apache-2.0、BSD-2-Clause、BSD-3-Clause、0BSD、BlueOak-1.0.0、CC0-1.0、Python-2.0）才可直接通过。MPL-2.0 依赖 MUST 在例外清单中登记且注明"仅以依赖方式使用，不修改其源文件"后才可通过。GPL、AGPL、LGPL、SSPL 系列许可证，以及缺失或无法识别的许可证 MUST 使检查失败，除非在例外清单中登记了包名、版本范围、许可证、理由和批准人。

#### Scenario: 引入 GPL 依赖

- **WHEN** 某个传递依赖声明的许可证为 GPL-3.0
- **THEN** 许可证检查以非零退出码结束，并输出该依赖的包名、版本和引入路径

#### Scenario: 许可证缺失

- **WHEN** 某个依赖没有声明许可证
- **THEN** 许可证检查以非零退出码结束，并把该依赖标为"许可证未知"

#### Scenario: 已登记的例外

- **WHEN** 某个 MPL-2.0 依赖已在例外清单中登记了版本范围、理由和批准人
- **THEN** 许可证检查对该依赖判定为通过，并在输出中标注其为例外

### Requirement: 最小 CLI 骨架

产品 SHALL 提供名为 `testops` 的命令行入口。`testops --version` MUST 输出与产品包版本一致的版本号并以退出码 0 结束。`testops --help` MUST 输出用法说明并以退出码 0 结束。未知命令或未知参数 MUST 在标准错误输出中给出提示，并以退出码 2 结束。CLI 在本能力范围内 MUST NOT 读写用户主目录、业务项目或网络。

#### Scenario: 查询版本

- **WHEN** 用户运行 `testops --version`
- **THEN** 标准输出中只包含产品包版本号，退出码为 0

#### Scenario: 未知命令

- **WHEN** 用户运行 `testops foo`
- **THEN** 标准错误输出中提示 `foo` 不是已知命令并给出查看帮助的方式，退出码为 2

### Requirement: 构建产物一致性

TypeScript 源码 SHALL 是唯一事实来源，仓库中入库的构建产物目录 MUST 只能由项目的构建命令生成。构建命令 MUST 在生成前清理旧产物，且只使用项目锁定版本的构建工具，不使用开发者全局安装的工具。项目 SHALL 提供构建产物一致性检查：在临时目录中重新构建，并与入库产物逐文件、逐字节比较，发现修改、新增或缺失的文件 MUST 使检查失败并列出这些文件。构建产物中存在被 Git 忽略的文件 MUST 使检查失败。在持续集成环境中，构建产物目录存在未提交的修改、未跟踪的文件或已删除的已跟踪文件 MUST 使检查失败。一致性检查 SHALL 被纳入统一验证命令，且 MUST NOT 提供跳过或忽略差异的选项。

#### Scenario: 源码修改后未重新构建

- **WHEN** 开发者修改了源码但没有重新构建，入库产物与重新构建的结果不同
- **THEN** 一致性检查以非零退出码结束，并列出内容不一致的产物文件

#### Scenario: 人工修改了构建产物

- **WHEN** 有人直接编辑了构建产物中的某个文件
- **THEN** 一致性检查以非零退出码结束，并指明该文件与重新构建的结果不一致

#### Scenario: 遗留的多余产物

- **WHEN** 构建产物目录中存在一个源码已不再生成的文件
- **THEN** 一致性检查以非零退出码结束，并把该文件列为多余文件

#### Scenario: 构建可重复

- **WHEN** 在相同源码和相同锁定依赖下连续构建两次
- **THEN** 两次构建输出的文件列表和每个文件的内容完全相同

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

### Requirement: 跨平台持续集成配置

仓库 SHALL 提供持续集成配置，在 macOS、Linux、Windows 三类系统上，使用 Node.js 22 和 24 两个大版本运行统一验证命令和安装冒烟验证。任一组合失败 MUST 使整体结果失败。

#### Scenario: 某平台失败

- **WHEN** 统一验证命令在 Windows 上失败，而在其他平台通过
- **THEN** 持续集成整体结果为失败，并能看到失败的平台与 Node.js 版本
