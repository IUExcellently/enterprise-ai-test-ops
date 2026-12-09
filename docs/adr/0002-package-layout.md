# ADR-0002: 单包分层结构

- 状态：Accepted
- 日期：2026-12-08

## 背景

产品通过 Git 地址分发（见 ADR-0003）。npm 从 Git 地址安装时只安装仓库根目录这一个包，workspace 子包无法被正常解析。同时架构要求核心层与工具、平台解耦。

## 决策

- 仓库根目录是唯一可安装的产品包 `ai-testops`，命令名 `testops`。
- 源码在 `src/` 下分层：`interfaces`（接入层）、`core`（核心层）、`adapters`（执行适配层）、`integrations`（外部集成层）、`shared`（通用工具）。
- 允许的依赖方向：`interfaces -> core/adapters/integrations/shared`，`adapters -> core/shared`，`integrations -> core/shared`，`core -> shared`；`shared` 不依赖其他层；禁止循环依赖。由 dependency-cruiser 检查（`npm run check:boundaries`）。
- 示例应用放在 `examples/`，不进入发布文件，也不作为 npm workspace。

## 备选方案

- npm 或 pnpm workspaces 多包：边界更硬，但 Git 安装路径下子包无法解析，需要额外的发布流程。
- 不分层的扁平结构：初期更快，但核心逻辑会逐渐与具体工具耦合，违反独立运行原则。

## 取舍与后果

- 好处：Git 安装路径简单可靠；分层边界由工具强制检查。
- 代价：层间边界靠检查规则而不是包边界，扩展方无法只安装某一层。
- 重新评估条件：决定发布到 npm registry 且确有独立分发子包的需求时。
