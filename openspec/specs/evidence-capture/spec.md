# evidence-capture Specification

## Purpose
为每次尝试采集截图、Trace、录像和日志等证据，按实际文件记录大小与 SHA-256，并对敏感数据做脱敏与密级控制。

## Requirements

### Requirement: 证据采集

执行时 SHALL 为每次尝试采集证据：UI 类测试 MUST 采集截图（无论通过或失败）；失败或出错的尝试 MUST 保留 Trace；Playwright 产生的录像、错误上下文和其他附件一并采集；测试的标准输出与标准错误不为空时 MUST 作为日志证据采集。每份证据 MUST 关联到运行、执行记录和尝试编号。首次失败与后续重试的证据 MUST 分别保留，MUST NOT 被后续尝试覆盖。证据文件 MUST 写入运行目录的 `artifacts/` 下，路径中不含原始文件名之外的用户输入，同名文件 MUST NOT 互相覆盖。

#### Scenario: 失败尝试的证据
- **WHEN** 一个 UI 用例断言失败
- **THEN** 该尝试至少有一份截图证据和一份 Trace 证据，均关联到该执行记录和尝试编号

#### Scenario: 重试的证据分别保留
- **WHEN** 用例第 1 次失败、第 2 次通过
- **THEN** 两次尝试各有自己的截图证据，第 1 次的证据仍然存在

### Requirement: 证据完整性

每份证据的元数据 SHALL 记录根据实际写入的文件计算的字节大小和 SHA-256，MUST NOT 使用来源程序提供的摘要。写入完成后 MUST 重新读取文件核对摘要，不一致时该运行 MUST 判为失败。证据性质：Playwright 直接产生的为原始采集，经过脱敏处理的日志为程序加工。

#### Scenario: 摘要来自实际文件
- **WHEN** 一份截图写入运行目录
- **THEN** 其元数据中的摘要等于对该文件重新计算的 SHA-256，大小等于文件字节数

### Requirement: 敏感数据保护

截图、录像、Trace、错误上下文等无法可靠脱敏的证据 MUST 标为密级 `confidential`、脱敏状态 `unredacted`，MUST NOT 标为公开。文本日志与写入执行记录的错误信息 MUST 在持久化前脱敏：替换用户通过参数声明的环境变量的值，以及常见的凭证形式（Authorization 头、Bearer 令牌、Cookie、密码与令牌键值对）；脱敏后的日志标为 `redacted`。产品 MUST NOT 把证据发送到任何外部服务。在支持文件权限的系统上，运行目录中新建的目录和文件 MUST 只允许当前用户访问。

#### Scenario: 日志中的令牌
- **WHEN** 测试输出中包含 `Authorization: Bearer abc.def.ghi`，且用户通过参数声明的环境变量值出现在输出中
- **THEN** 写入运行目录的日志中这两处都被替换为脱敏标记，原值不出现在运行目录的任何文本文件中

#### Scenario: 截图密级
- **WHEN** 采集一份截图
- **THEN** 其元数据的密级为 `confidential`，脱敏状态为 `unredacted`
