import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";
import { parseArgs } from "node:util";
import { scanAssetPath } from "../../adapters/fs-asset-source/index.js";
import { exceptionContext, verifyException, } from "../../core/exception-audit/index.js";
import { ExitCode } from "../../shared/exit-codes.js";
const usage = "testops exception <run-dir> (--digest | --record <json> --signature <base64-file> --public-key <trusted-pem> --reviewer <trusted-id>) [--json]";
function read(path, max) {
    const fd = openSync(path, constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW);
    try {
        const st = fstatSync(fd);
        if (!st.isFile() || st.size > max)
            throw new Error();
        const b = Buffer.alloc(max + 1);
        let n = 0;
        while (n <= max) {
            const count = readSync(fd, b, n, b.length - n, null);
            if (!count)
                break;
            n += count;
        }
        if (n > max || n !== st.size)
            throw new Error();
        return b.subarray(0, n);
    }
    finally {
        closeSync(fd);
    }
}
export function runException(argv, io) {
    let p;
    try {
        p = parseArgs({
            args: [...argv],
            allowPositionals: true,
            strict: true,
            options: {
                digest: { type: "boolean" },
                record: { type: "string" },
                signature: { type: "string" },
                "public-key": { type: "string" },
                reviewer: { type: "string" },
                json: { type: "boolean" },
                help: { type: "boolean", short: "h" },
            },
        });
    }
    catch {
        io.stderr(usage + "\n");
        return ExitCode.Usage;
    }
    const v = p.values;
    if (v.help) {
        io.stdout(usage + "\n只读审计，不改变自动门禁。\n");
        return ExitCode.Success;
    }
    const target = p.positionals[0];
    if (!target ||
        p.positionals.length !== 1 ||
        (v.digest
            ? [v.record, v.signature, v["public-key"], v.reviewer].some((x) => x !== undefined)
            : !(v.record && v.signature && v["public-key"] && v.reviewer))) {
        io.stderr(usage + "\n");
        return ExitCode.Usage;
    }
    try {
        const ctx = exceptionContext(scanAssetPath(target));
        const receipt = v.digest
            ? ctx
            : verifyException(ctx, read(v.record, 32768), read(v.signature, 256).toString("utf8"), read(v["public-key"], 8192).toString("utf8"), v.reviewer);
        io.stdout(JSON.stringify(receipt, null, v.json ? undefined : 2) + "\n");
        return ExitCode.Success;
    }
    catch {
        io.stderr("例外审计失败：请核对运行、记录、审核人及受信公钥；未改变门禁或验收。\n");
        return ExitCode.Failure;
    }
}
