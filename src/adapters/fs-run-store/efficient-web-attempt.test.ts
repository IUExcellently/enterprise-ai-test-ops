import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  readEfficientWebAttempt as read,
  reserveEfficientWebAttempt as reserve,
  settleEfficientWebAttempt as settle,
} from "./efficient-web-attempt.js";

const hash = (c: string) => "sha256:" + c.repeat(64);
const binding = {
  attemptDigest: hash("a"),
  admissionDigest: hash("b"),
  executorDigest: hash("c"),
};
const observed = { kind: "observed", observationDigest: hash("d") } as const;
let root: string;
beforeEach(() => {
  root = mkdtempSync(join(realpathSync.native(tmpdir()), "web-journal-"));
});
afterEach(() => {
  rmSync(root, { recursive: true });
});

it("重启、换审批、换执行器都不能重用同一运行", () => {
  expect(() => settle(root, binding, observed)).toThrow();
  reserve(root, binding);
  expect(read(root, binding)).toEqual({
    state: "reserved",
    executionAuthorized: false,
    mayRetry: false,
  });
  expect(() =>
    reserve(root, { ...binding, admissionDigest: hash("e") }),
  ).toThrow();
  expect(() =>
    settle(root, { ...binding, executorDigest: hash("e") }, observed),
  ).toThrow();
  expect(settle(root, binding, observed).state).toBe("observed");
  expect(() => settle(root, binding, observed)).toThrow();
  expect(() => reserve(root, binding)).toThrow();
});

it("未知状态不能重跑，禁止额外数据", () => {
  reserve(root, binding);
  const extra = { ...observed, body: "未批准" };
  expect(() => settle(root, binding, extra)).toThrow();
  settle(root, binding, { kind: "unknown", reason: "interrupted" });
  expect(read(root, binding).state).toBe("unknown");
  expect(() => reserve(root, binding)).toThrow();
});

it("拒绝链接、开放目录及残缺记录", () => {
  symlinkSync(root, join(root, "alias"));
  expect(() => reserve(join(root, "alias"), binding)).toThrow();
  chmodSync(root, 0o755);
  expect(() => reserve(root, binding)).toThrow();
  chmodSync(root, 0o700);
  reserve(root, binding);
  const mark = readdirSync(root).find((name) => name.endsWith(".reserved"));
  if (!mark) throw new Error("缺少断点");
  writeFileSync(join(root, mark), "");
  expect(() => read(root, binding)).toThrow();
  expect(() => reserve(root, binding)).toThrow();
});
