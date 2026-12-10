// 测试执行的核心逻辑对外入口：计划、事件解析、结果转换、安全判断与脱敏。纯函数，不做 I/O。
export { convertRun, isTextMediaType } from './convert.js';
export { parseReporterEvents, REPORTER_EVENT_VERSION } from './events.js';
export { buildRunPlan, configurationsOf, grepForCases } from './plan.js';
export { checkTargetEnvironment, REDACTED, REDACTION_METHOD, redactText, toShortText, toText } from './safety.js';
