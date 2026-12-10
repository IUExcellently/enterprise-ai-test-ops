// Playwright 执行适配器：Reporter 在用户的 Playwright 进程中运行，其余部分在 testops 进程中运行（design D1、D2）。
export { executePlaywright, PlaywrightMissingError, REPORTER_PATH, resolvePlaywright, writeWrapperConfig, type ExecutionOutcome, type PlaywrightInstall } from './runner.js';
