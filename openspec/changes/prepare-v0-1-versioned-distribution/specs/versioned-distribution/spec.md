## ADDED Requirements

### Requirement: 最终制品可归因
预构建包 SHALL 绑定版本、提交、SHA-256、文件及运行时依赖许可证；不同制品的验证记录不得混用。

#### Scenario: 渠道未获授权
- **WHEN** 仅已完成本地打包或旧版本的远程安装
- **THEN** 清单 SHALL 将新制品远程安装标记为未验证，并不得宣布发布。
