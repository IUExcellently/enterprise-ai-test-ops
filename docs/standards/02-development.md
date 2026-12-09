# 开发规范

## 开发规范

### 语言与代码

- 运行时 Node.js 22.12.0 及以上，TypeScript 严格模式，ESM。工具链版本见 `docs/adr/0001-runtime-and-language.md`。
- 代码标识符、协议字段、CLI 命令使用英文；文档、OpenSpec 产出物、阶段报告和代码注释默认使用中文。
- 注释说明"为什么"，不重复代码已经表达的"做什么"。兼容处理、降级逻辑和边界情况必须注释。
- 外部输入（文件、网络、子进程输出、AI 产出）一律先视为 `unknown`，校验后再使用。

### 工作流

- 所有正式需求、架构变更、功能开发和技术债务都通过 OpenSpec Change 管理：探索、提案、规范、任务、实现、验证、归档。
- 一个 Change 只做一件事，范围明确、可独立验证、可回滚。
- 提交前必须运行 `npm run verify` 并通过；涉及安装路径的改动还要运行 `npm run verify:install`。
- 不覆盖未提交的代码，不执行破坏性 Git 操作，未经授权不推送远程、不发布、不部署。

### 依赖

- 新增依赖前先确认许可证、维护状态和是否真的需要；运行时依赖要比开发依赖更谨慎。
- 版本由 `package-lock.json` 锁定；依赖升级作为独立改动进行。
- TypeScript 锁定精确版本，因为编译器版本决定入库产物的内容。

### 构建产物 dist/

- `dist/` 是入库的构建产物，TypeScript 源码是唯一事实来源，禁止人工修改 `dist/`。
- 修改 `src/` 后必须运行 `npm run build:dist`，并把 `dist/` 的变化与源码放在同一次提交中。
- `npm run check:dist` 会在临时目录中重新构建并逐字节比较，在 CI 中还会检查 `dist/` 与提交是否一致。它没有跳过选项；出现差异时，唯一正确的做法是重新构建。
- 包清单中不得新增名为 `prepare`、`prepack`、`preinstall`、`install`、`postinstall`、`build` 的脚本，也不得新增 `workspaces`，原因见 `docs/adr/0003-distribution-via-git.md`。
