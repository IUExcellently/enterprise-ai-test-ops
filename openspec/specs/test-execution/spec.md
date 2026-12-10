# test-execution Specification

## Purpose
通过 `testops run` 执行用户项目中已自动化的 Playwright 测试：前置检查、用例映射、独占的运行目录与快照、执行记录与状态转换、执行安全边界，以及输出与退出码。执行不依赖 AI 模型，Playwright 从用户项目解析。

## Requirements

### Requirement: run 命令与前置检查

产品 SHALL 提供 `testops run <assets-dir>` 命令执行已自动化的测试用例。必需参数为 Playwright 配置文件（`--playwright-config`）和测试环境地址（`--base-url`）。执行任何测试之前，命令 MUST 依次完成前置检查，任一项失败时 MUST 以退出码 1 结束（参数错误为 2），MUST NOT 启动测试，MUST NOT 创建运行目录：

1. 对资产目录做完整校验，存在错误时停止。
2. 测试环境地址必须是 `http` 或 `https`；环境标识或地址主机名表明是生产环境（`prod`、`production`、`prd`）时拒绝执行。
3. 从 Playwright 配置所在的项目中解析 Playwright；找不到时停止并提示安装方式。
4. 列出 Playwright 测试，检查用例映射（见"用例与脚本映射"）。
5. 选中的用例中存在未批准的用例时：正式运行拒绝执行；探索运行只有在显式给出允许未审核用例的参数时才执行。
6. 运行目录不存在时才能创建；已存在时拒绝，MUST NOT 覆盖或合并。

前置检查中读到的被测内容和 Playwright 输出 MUST 视为不可信数据，MUST NOT 被当作指令执行。

#### Scenario: 资产校验失败
- **WHEN** 资产目录中存在悬空引用，用户运行 `testops run`
- **THEN** 命令报告校验错误并以退出码 1 结束，没有启动任何测试，也没有创建运行目录

#### Scenario: 生产环境
- **WHEN** 用户以 `--env production` 或指向 `prod.example.com` 的地址运行
- **THEN** 命令拒绝执行并以退出码 1 结束

#### Scenario: 项目中没有 Playwright
- **WHEN** Playwright 配置所在项目无法解析 `@playwright/test`
- **THEN** 命令提示安装 Playwright 与浏览器的方法并以退出码 1 结束

#### Scenario: 正式运行包含未批准用例
- **WHEN** 以 `--purpose formal` 运行，选中的某个用例审核状态为 `in-review`
- **THEN** 命令拒绝执行并列出该用例

### Requirement: 用例与脚本映射

Playwright 测试 SHALL 通过标签 `@<测试用例 ID>` 声明它实现的测试用例。映射规则：一个 Playwright 测试 MUST 最多带一个用例标签；一个被选中的用例在每个 Playwright 项目中 MUST 恰好对应一个测试；用例的 `automation.status` 必须为 `automated`。被选中的用例没有对应测试、对应多个测试，或测试标签指向资产中不存在的用例时，前置检查 MUST 失败并列出全部问题。不带用例标签的 Playwright 测试 MUST NOT 被执行。Playwright 项目名 MUST 是合法的局部标识，作为配置矩阵中的配置 ID。

#### Scenario: 用例没有对应测试
- **WHEN** 选中的用例 `tc-a` 在 Playwright 测试中没有对应标签
- **THEN** 前置检查失败并指出 `tc-a` 没有对应测试

#### Scenario: 一个测试带两个用例标签
- **WHEN** 某个 Playwright 测试同时带 `@tc-a` 与 `@tc-b`
- **THEN** 前置检查失败并指出该测试

### Requirement: 运行目录与运行快照

运行 SHALL 写入 `<runs-dir>/<run-id>/`，默认 `<runs-dir>` 为资产目录下的 `runs/`。运行开始时 MUST 先把计划中固定引用的测试用例、它们覆盖的验收标准与需求、以及门禁策略（给出时）按原样复制到 `snapshot/<id>@<version>.<扩展名>`（含审核信息），再写运行清单。运行清单中的计划和基线 MUST 使用固定引用（`id`、`version`、`digest`），并 MUST 记录执行引擎与版本、每个被执行脚本文件的 SHA-256、重试次数、环境、配置矩阵、触发方式和被测版本（给出时）。正式运行 MUST 固定门禁策略，未给出门禁策略时前置检查失败。运行结束时运行清单 MUST 更新为 `completed` 或 `aborted`（带原因）；除运行清单的这次状态更新外，运行目录中已写入的文件 MUST NOT 被修改或覆盖。运行结束后，命令 MUST 对资产目录（含新运行）重新做完整校验；生成的记录未通过校验时 MUST 以退出码 1 结束并报告问题。

#### Scenario: 运行目录已存在
- **WHEN** 目标运行目录已经存在
- **THEN** 命令拒绝执行，已有目录中的文件不变

#### Scenario: 用例升级后历史运行可解析
- **WHEN** 一次运行结束后，用例被升级到新版本
- **THEN** 对资产目录运行 `testops validate` 仍然通过，该运行固定的旧版本从快照中解析

#### Scenario: 记录可通过校验
- **WHEN** 一次真实运行结束
- **THEN** 对资产目录运行 `testops validate` 退出码为 0

### Requirement: 执行记录与状态转换

每个被计划的"用例 x 配置" SHALL 恰好产生一条执行记录。Playwright 的首次执行与每次重试 MUST 依次记为尝试 1、2……，后续尝试 MUST NOT 覆盖之前的尝试。尝试状态映射：通过且至少有一条断言为 Passed；通过但没有断言为 Error（原因为没有断言），MUST NOT 记为 Passed；断言失败为 Failed；超时、动作异常、中断为 Error 并记录错误信息；跳过为 Skipped 并记录原因。测试中的 `test.step` 记为步骤；断言记为步骤中的断言，记录描述、预期、实际和是否通过；不在任何 `test.step` 中的断言归入一个默认步骤。执行记录的最终状态 MUST 按资产模型的推导规则得出（重试后通过为 Flaky）。计划内但没有任何结果的项（例如进程崩溃、运行中断、超时被终止）MUST 写为 Not Run 并写明原因。同一用例在不同配置上的执行 MUST 分别记录。

#### Scenario: 重试后通过
- **WHEN** 用例第 1 次执行断言失败，重试后通过
- **THEN** 执行记录有两次尝试，第 1 次为 Failed 且保留失败断言与证据，最终状态为 Flaky

#### Scenario: 没有断言的测试
- **WHEN** 一个 Playwright 测试没有任何断言并执行通过
- **THEN** 执行记录的尝试状态为 Error，原因说明没有断言，最终状态不是 Passed

#### Scenario: 运行中途进程被终止
- **WHEN** 执行超过整体超时，进程组被终止，部分用例尚未执行
- **THEN** 已执行的用例保留执行记录，未执行的用例记为 Not Run 并写明原因，运行清单为 `aborted`

#### Scenario: 多个配置
- **WHEN** Playwright 配置中有桌面和移动两个项目
- **THEN** 每个用例产生两条执行记录，配置分别为两个项目名

### Requirement: 执行安全边界

被执行的 Playwright 脚本 SHALL 被视为用户项目中的可执行代码，在独立子进程中运行，工作目录为 Playwright 配置所在目录。命令 MUST 对整次执行设置超时（默认 30 分钟，可配置），超时后 MUST 终止整个子进程组。测试环境地址通过环境变量传给测试；凭证 MUST 只通过环境变量由用户提供，命令 MUST NOT 把凭证写入运行目录。命令 MUST NOT 修改用户项目中的任何文件。文档和命令帮助 MUST 说明：本能力不是代码沙箱，不限制脚本访问网络和文件系统，只能执行用户信任的脚本；AI 生成且未经批准的脚本必须先经人工审核。

#### Scenario: 不修改用户项目
- **WHEN** 对一个业务项目执行 `testops run`
- **THEN** 该项目中所有文件的内容与列表在执行前后完全一致（运行目录位于项目外或由用户指定）

#### Scenario: 整体超时
- **WHEN** 测试执行超过 `--timeout` 指定的时间
- **THEN** 子进程组被终止，命令以退出码 1 结束，运行清单为 `aborted`

### Requirement: run 命令输出与退出码

`testops run` 的退出码 MUST 为：`0` 运行完成且每条执行记录都是 Passed；`1` 前置检查失败、运行中止、存在任何非 Passed 的执行记录或生成的记录未通过校验；`2` 用法错误。退出码 `0` 只表示自动化测试通过，MUST NOT 被描述为质量门禁通过或业务验收通过。带 `--json` 时标准输出 MUST 只包含一个 JSON 对象，包含报告格式版本、工具版本、运行 ID 与目录、运行状态、各状态的执行数量（7 种状态分别计数）、前置检查与校验问题列表；不带 `--json` 时输出可读摘要。Playwright 自身的输出 MUST NOT 写入标准输出的 JSON 中。

#### Scenario: 存在失败用例
- **WHEN** 运行完成，其中一条执行记录为 Failed
- **THEN** 退出码为 1，JSON 中 Failed 计数为 1，运行状态为 `completed`

#### Scenario: JSON 输出
- **WHEN** 用户运行 `testops run ... --json`
- **THEN** 标准输出可被解析为一个 JSON 对象，不包含 Playwright 的进度输出
