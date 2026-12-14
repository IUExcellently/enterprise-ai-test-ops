import {
  closeSync,
  constants as F,
  fstatSync,
  fsyncSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { canonicalJson } from "../../core/assets/digest.js";

// 调用方必须从独立、稳定的运行身份派生 attemptDigest，不得按重启次数或审批版本重新生成。
// 仅用于可信本机目录内的中断对账，不是执行票据、正式证据或同 UID 防篡改机制。
export interface EfficientWebAttemptBinding {
  attemptDigest: string;
  admissionDigest: string;
  executorDigest: string;
}
export type EfficientWebTerminal =
  | { kind: "observed"; observationDigest: string }
  | { kind: "unknown"; reason: "cancelled" | "interrupted" | "indeterminate" };

function check(ok: unknown): asserts ok {
  if (!ok) throw new Error("Web 断点不可信，停止并人工对账");
}

function digest(value: unknown) {
  check(typeof value === "string" && /^sha256:[a-f0-9]{64}$/.test(value));
  return value;
}

function clean(value: EfficientWebTerminal): EfficientWebTerminal {
  check(
    Object.keys(value).length === 2 &&
      Object.hasOwn(value, "kind") &&
      Object.hasOwn(
        value,
        value.kind === "observed" ? "observationDigest" : "reason",
      ),
  );
  if (value.kind === "observed")
    return {
      kind: "observed",
      observationDigest: digest(value.observationDigest),
    };
  check(
    value.kind === "unknown" &&
      ["cancelled", "interrupted", "indeterminate"].includes(value.reason),
  );
  return { kind: "unknown", reason: value.reason };
}

function verify(fd: number, path: string, directory = false) {
  const stat = fstatSync(fd);
  const entry = lstatSync(path);
  check(
    stat.uid === process.getuid?.() &&
      stat.dev === entry.dev &&
      stat.ino === entry.ino,
  );
  check(
    directory
      ? stat.isDirectory() && (stat.mode & 0o7777) === 0o700
      : stat.isFile() && stat.nlink === 1 && (stat.mode & 0o7777) === 0o600,
  );
}

function append(parent: number, path: string, data: string) {
  const fd = openSync(
    path,
    F.O_WRONLY | F.O_CREAT | F.O_EXCL | F.O_NOFOLLOW,
    0o600,
  );
  try {
    verify(fd, path);
    writeFileSync(fd, data);
    fsyncSync(fd);
    fsyncSync(parent);
  } finally {
    closeSync(fd);
  }
}

function read(path: string) {
  let fd: number;
  try {
    fd = openSync(path, F.O_RDONLY | F.O_NOFOLLOW | F.O_NONBLOCK);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  try {
    verify(fd, path);
    const bytes = Buffer.alloc(1025);
    const count = readSync(fd, bytes, 0, bytes.length, 0);
    check(count > 0 && count <= 1024 && count === fstatSync(fd).size);
    return bytes.toString("utf8", 0, count);
  } finally {
    closeSync(fd);
  }
}

function status(state: "reserved" | "observed" | "unknown") {
  return { state, executionAuthorized: false, mayRetry: false } as const;
}

function journal(
  root: string,
  input: EfficientWebAttemptBinding,
  action: "reserve" | "read" | EfficientWebTerminal,
) {
  check(
    Object.keys(input).length === 3 &&
      ["attemptDigest", "admissionDigest", "executorDigest"].every((key) =>
        Object.hasOwn(input, key),
      ) &&
      realpathSync.native(root) === root,
  );
  const binding = {
    attemptDigest: digest(input.attemptDigest),
    admissionDigest: digest(input.admissionDigest),
    executorDigest: digest(input.executorDigest),
  };
  const base = join(root, "web-v2-" + binding.attemptDigest.slice(7));
  const mark = base + ".reserved";
  const end = base + ".terminal";
  const expected = canonicalJson(binding);
  const parent = openSync(root, F.O_RDONLY | F.O_DIRECTORY | F.O_NOFOLLOW);
  try {
    verify(parent, root, true);
    if (action === "reserve") {
      check(read(end) === undefined);
      append(parent, mark, expected);
    }
    check(read(mark) === expected);
    if (typeof action !== "string")
      append(parent, end, canonicalJson({ binding, terminal: clean(action) }));
    const record = read(end);
    verify(parent, root, true);
    check(realpathSync.native(root) === root);
    if (record === undefined) {
      check(typeof action === "string");
      return status("reserved");
    }
    check(action !== "reserve");
    const parsed = JSON.parse(record) as { terminal: EfficientWebTerminal };
    const terminal = clean(parsed.terminal);
    check(record === canonicalJson({ binding, terminal }));
    return status(terminal.kind);
  } finally {
    closeSync(parent);
  }
}

export function reserveEfficientWebAttempt(
  root: string,
  binding: EfficientWebAttemptBinding,
) {
  return journal(root, binding, "reserve");
}
export function settleEfficientWebAttempt(
  root: string,
  binding: EfficientWebAttemptBinding,
  terminal: EfficientWebTerminal,
) {
  return journal(root, binding, clean(terminal));
}
export function readEfficientWebAttempt(
  root: string,
  binding: EfficientWebAttemptBinding,
) {
  return journal(root, binding, "read");
}
