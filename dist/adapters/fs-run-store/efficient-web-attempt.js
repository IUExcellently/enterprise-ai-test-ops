import { closeSync, constants as F, fstatSync, fsyncSync, lstatSync, openSync, readSync, realpathSync, writeFileSync, } from "node:fs";
import { join } from "node:path";
import { canonicalJson } from "../../core/assets/digest.js";
function check(ok) {
    if (!ok)
        throw new Error("Web 断点不可信，停止并人工对账");
}
function digest(value) {
    check(typeof value === "string" && /^sha256:[a-f0-9]{64}$/.test(value));
    return value;
}
function clean(value) {
    check(Object.keys(value).length === 2 &&
        Object.hasOwn(value, "kind") &&
        Object.hasOwn(value, value.kind === "observed" ? "observationDigest" : "reason"));
    if (value.kind === "observed")
        return {
            kind: "observed",
            observationDigest: digest(value.observationDigest),
        };
    check(value.kind === "unknown" &&
        ["cancelled", "interrupted", "indeterminate"].includes(value.reason));
    return { kind: "unknown", reason: value.reason };
}
function verify(fd, path, directory = false) {
    const stat = fstatSync(fd);
    const entry = lstatSync(path);
    check(stat.uid === process.getuid?.() &&
        stat.dev === entry.dev &&
        stat.ino === entry.ino);
    check(directory
        ? stat.isDirectory() && (stat.mode & 0o7777) === 0o700
        : stat.isFile() && stat.nlink === 1 && (stat.mode & 0o7777) === 0o600);
}
function append(parent, path, data) {
    const fd = openSync(path, F.O_WRONLY | F.O_CREAT | F.O_EXCL | F.O_NOFOLLOW, 0o600);
    try {
        verify(fd, path);
        writeFileSync(fd, data);
        fsyncSync(fd);
        fsyncSync(parent);
    }
    finally {
        closeSync(fd);
    }
}
function read(path) {
    let fd;
    try {
        fd = openSync(path, F.O_RDONLY | F.O_NOFOLLOW | F.O_NONBLOCK);
    }
    catch (error) {
        if (error.code === "ENOENT")
            return undefined;
        throw error;
    }
    try {
        verify(fd, path);
        const bytes = Buffer.alloc(1025);
        const count = readSync(fd, bytes, 0, bytes.length, 0);
        check(count > 0 && count <= 1024 && count === fstatSync(fd).size);
        return bytes.toString("utf8", 0, count);
    }
    finally {
        closeSync(fd);
    }
}
function status(state) {
    return { state, executionAuthorized: false, mayRetry: false };
}
function journal(root, input, action) {
    check(Object.keys(input).length === 3 &&
        ["attemptDigest", "admissionDigest", "executorDigest"].every((key) => Object.hasOwn(input, key)) &&
        realpathSync.native(root) === root);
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
        const parsed = JSON.parse(record);
        const terminal = clean(parsed.terminal);
        check(record === canonicalJson({ binding, terminal }));
        return status(terminal.kind);
    }
    finally {
        closeSync(parent);
    }
}
export function reserveEfficientWebAttempt(root, binding) {
    return journal(root, binding, "reserve");
}
export function settleEfficientWebAttempt(root, binding, terminal) {
    return journal(root, binding, clean(terminal));
}
export function readEfficientWebAttempt(root, binding) {
    return journal(root, binding, "read");
}
