#!/usr/bin/env node
// @ts-check
// npm run verify:demo：示例应用基准自检（add-demo-target-app design D7）。
// 用法：node scripts/verify-demo.mjs [--repeat <n>] [--defect <id>] [--report <file>]
// 每轮启动全新的应用进程、执行全部参考测试，再与答案文件比较；结束时停止所有它启动的进程。
import { spawn } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { parse as parseYaml } from 'yaml';
import { repoRoot } from './lib/build.mjs';
import { checkMapping, collectOutcomes, expectedFailuresOf, judgeRound, planRounds } from './lib/demo-benchmark.mjs';

const APP_DIR = join(repoRoot, 'examples/demo-target-app');
const MAIN = join(APP_DIR, 'server/main.mjs');
const CONFIG = join(APP_DIR, 'playwright.config.mjs');
const READY_TIMEOUT_MS = 15_000;
const RUN_TIMEOUT_MS = 180_000;
/** @type {Set<import('node:child_process').ChildProcess>} */
const children = new Set();
const log = (/** @type {string} */ m) => process.stdout.write(`${m}\n`);

/** @param {string} message @returns {never} */
function fail(message, code = 1) {
  process.stderr.write(`错误：${message}\n`);
  stopAll();
  process.exit(code);
}

let args;
try {
  args = parseArgs({
    args: process.argv.slice(2),
    strict: true,
    options: { repeat: { type: 'string' }, defect: { type: 'string' }, report: { type: 'string' } },
  }).values;
} catch (error) {
  fail(`${error instanceof Error ? error.message : String(error)}\n用法：node scripts/verify-demo.mjs [--repeat <n>] [--defect <id>] [--report <file>]`, 2);
}
const repeat = args.repeat === undefined ? 2 : Number(args.repeat);
if (!Number.isInteger(repeat) || repeat < 1 || repeat > 20) fail('--repeat 必须是 1 到 20 之间的整数', 2);

/** @type {{ id: string, detectedBy: string[] }[]} */
const catalog = /** @type {{ defects: { id: string, detectedBy: string[] }[] }} */ (parseUnknown(readFileSync(join(APP_DIR, 'defects/catalog.json'), 'utf8'))).defects;
if (args.defect !== undefined && !catalog.some((d) => d.id === args.defect)) fail(`未知的缺陷 ID：${args.defect}`, 2);
const caseIds = readdirSync(join(APP_DIR, 'testops/test-cases'))
  .filter((f) => /\.ya?ml$/.test(f))
  .map((f) => /** @type {{ id: string }} */ (parseYamlUnknown(readFileSync(join(APP_DIR, 'testops/test-cases', f), 'utf8'))).id)
  .sort();

const require = createRequire(import.meta.url);
/** @type {string} */
let playwrightCli;
try {
  playwrightCli = require.resolve('@playwright/test/cli');
} catch {
  fail('找不到 @playwright/test。请先运行 npm install。');
}

const work = mkdtempSync(join(tmpdir(), 'testops-verify-demo-'));
process.on('exit', () => {
  stopAllSync();
  rmSync(work, { recursive: true, force: true });
});
for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM'])) process.on(sig, () => fail(`收到 ${sig}，已停止`));

const started = Date.now();
const env = await environmentInfo();
log(`环境：Node ${process.version}，Playwright ${env.playwright}，Chromium ${env.browser}，${process.platform} ${process.arch}`);

// 1. 映射检查：参考测试与用例一一对应（不需要应用进程）
const listed = await runPlaywright(['--list'], {});
const listing = collectOutcomes(listed.report);
const mappingProblems = [...listing.errors, ...checkMapping(caseIds, listing.outcomes, listing.untagged)];
if (mappingProblems.length > 0) fail(`参考测试与用例不对应：\n  ${mappingProblems.join('\n  ')}`);
log(`映射检查通过：${caseIds.length} 个用例与参考测试一一对应。`);

// 2. 逐轮执行
const rounds = planRounds(catalog.map((d) => d.id), repeat, args.defect);
/** @type {object[]} */
const results = [];
let allOk = true;
for (const round of rounds) {
  const t0 = Date.now();
  const app = await startApp(round.defects);
  /** @type {{ ok: boolean } & Record<string, unknown>} */
  let row;
  try {
    const run = await runPlaywright([], { DEMO_BASE_URL: app.url, DEMO_CONTROL_TOKEN: app.controlToken });
    const { outcomes, errors } = collectOutcomes(run.report);
    const judgement = judgeRound(caseIds, expectedFailuresOf(catalog, round.defects), outcomes);
    row = { ...round, ...judgement, ok: judgement.ok && errors.length === 0, reportErrors: errors, playwrightExit: run.code };
  } finally {
    await stopApp(app.child);
  }
  row.durationMs = Date.now() - t0;
  results.push(row);
  allOk &&= row.ok;
  const r = /** @type {import('./lib/demo-benchmark.mjs').RoundJudgement & { label: string, durationMs: number, reportErrors: string[] }} */ (/** @type {unknown} */ (row));
  log(
    `[${row.ok ? '符合' : '不符'}] ${r.label.padEnd(12)} 失败=${fmt(r.failed)} 预期=${fmt(r.expectedFailures)} 漏报=${fmt(r.missed)} 误报=${fmt(r.falsePositives)}` +
      `${r.incomplete.length ? ` 未完成=${fmt(r.incomplete)}` : ''}${r.unknown.length ? ` 未知=${fmt(r.unknown)}` : ''}${r.reportErrors.length ? ` 报告错误=${r.reportErrors.length}` : ''} ${r.durationMs}ms`,
  );
}

const summary = {
  reportVersion: 1,
  status: allOk ? 'ok' : 'mismatch',
  complete: args.defect === undefined,
  startedAt: new Date(started).toISOString(),
  durationMs: Date.now() - started,
  environment: { node: process.version, platform: process.platform, arch: process.arch, ...env },
  cases: caseIds.length,
  defects: catalog.length,
  rounds: results,
};
if (args.report) writeFileSync(resolve(args.report), `${JSON.stringify(summary, null, 2)}\n`);
log(
  `基准自检：${results.length} 轮，${results.filter((r) => /** @type {{ ok: boolean }} */ (r).ok).length} 轮符合；结果：${allOk ? '全部符合' : '存在不符'}` +
    `${summary.complete ? '' : '（只运行了指定缺陷，不是完整基准）'}。`,
);
process.exitCode = allOk ? 0 : 1;

// ---- 辅助函数 ----

/** @param {string} text @returns {unknown} */
function parseUnknown(text) {
  return JSON.parse(text);
}
/** @param {string} text @returns {unknown} */
function parseYamlUnknown(text) {
  return parseYaml(text);
}
/** @param {string[]} list */
function fmt(list) {
  return list.length === 0 ? '-' : list.join(',');
}

/** 读取 Playwright 与浏览器版本；浏览器不可用时直接失败并给出安装提示。 */
async function environmentInfo() {
  /** @type {{ chromium: { launch: () => Promise<{ version: () => string, close: () => Promise<void> }> } }} */
  const pw = /** @type {never} */ (await import('@playwright/test'));
  const pkg = /** @type {{ version: string }} */ (parseUnknown(readFileSync(require.resolve('@playwright/test/package.json'), 'utf8')));
  try {
    const browser = await pw.chromium.launch();
    const version = browser.version();
    await browser.close();
    return { playwright: pkg.version, browser: version };
  } catch (error) {
    return fail(`无法启动 Chromium：${error instanceof Error ? error.message.split('\n')[0] : String(error)}\n请运行 npx playwright install chromium`);
  }
}

/**
 * 启动示例应用并等待就绪信息。
 * @param {string[]} defects
 */
function startApp(defects) {
  return new Promise(
    /** @param {(v: { child: import('node:child_process').ChildProcess, url: string, controlToken: string }) => void} res */
    (res) => {
      const child = spawn(process.execPath, [MAIN, ...(defects.length ? ['--defects', defects.join(',')] : [])], { stdio: ['ignore', 'pipe', 'pipe'] });
      children.add(child);
      let out = '';
      let err = '';
      const timer = setTimeout(() => fail(`示例应用在 ${READY_TIMEOUT_MS}ms 内没有就绪`), READY_TIMEOUT_MS);
      child.stderr.on('data', (d) => (err += String(d)));
      child.stdout.on('data', (d) => {
        out += String(d);
        const line = out.split('\n')[0];
        if (!out.includes('\n') || line === undefined) return;
        clearTimeout(timer);
        const ready = /** @type {{ event?: string, url?: string, controlToken?: string }} */ (parseUnknown(line));
        if (ready.event !== 'ready' || !ready.url || !ready.controlToken) fail('示例应用的就绪信息格式不正确');
        res({ child, url: ready.url, controlToken: ready.controlToken });
      });
      child.on('exit', (code) => {
        children.delete(child);
        if (!out.includes('\n')) {
          clearTimeout(timer);
          fail(`示例应用启动失败（退出码 ${String(code)}）：${err.trim()}`);
        }
      });
    },
  );
}

/** 先 SIGTERM，3 秒后仍未退出则 SIGKILL。 @param {import('node:child_process').ChildProcess} child */
function stopApp(child) {
  return new Promise((res) => {
    if (child.exitCode !== null || child.signalCode !== null) return res(undefined);
    const timer = setTimeout(() => child.kill('SIGKILL'), 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      res(undefined);
    });
    child.kill('SIGTERM');
  });
}
function stopAll() {
  for (const c of children) c.kill('SIGKILL');
}
function stopAllSync() {
  stopAll();
}

/**
 * 运行 playwright test，使用内置 JSON Reporter 输出到临时文件。
 * @param {string[]} extra @param {Record<string, string>} vars
 * @returns {Promise<{ code: number | null, report: unknown }>}
 */
function runPlaywright(extra, vars) {
  const output = join(work, `report-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
  return new Promise((res) => {
    const child = spawn(process.execPath, [playwrightCli, 'test', '-c', CONFIG, '--reporter=json', ...extra], {
      cwd: APP_DIR,
      env: { ...process.env, ...vars, PLAYWRIGHT_JSON_OUTPUT_NAME: output, FORCE_COLOR: '0' },
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    children.add(child);
    let err = '';
    child.stderr.on('data', (d) => (err += String(d)));
    const timer = setTimeout(() => child.kill('SIGKILL'), RUN_TIMEOUT_MS);
    child.on('exit', (code) => {
      clearTimeout(timer);
      children.delete(child);
      /** @type {unknown} */
      let report = { errors: [{ message: `Playwright 没有生成 JSON 报告（退出码 ${String(code)}）：${err.trim().slice(0, 500)}` }], suites: [] };
      try {
        report = parseUnknown(readFileSync(output, 'utf8'));
      } catch {
        // 保留上面的错误报告，由判定逻辑计为不符
      }
      res({ code, report });
    });
  });
}
