import { createHash, createPublicKey, verify } from "node:crypto";
import { assess } from "../assessment/model.js";
import {
  canonicalJson,
  compareText,
  parseAssetBytes,
  type AssetScan,
} from "../assets/index.js";

const hash = (bytes: string | Uint8Array) =>
  "sha256:" + createHash("sha256").update(bytes).digest("hex");
const reject = (): never => {
  throw new Error("例外记录或签名不符合审计要求");
};
export function exceptionContext(scan: AssetScan) {
  const a = assess(scan);
  if (
    !a.valid ||
    a.run.purpose !== "formal" ||
    a.run.state !== "completed" ||
    !a.run.finishedAt ||
    a.gate.outcome !== "blocked" ||
    scan.issues.length
  )
    throw new Error("仅支持完整、有效且门禁阻塞的正式运行");
  const files = scan.entries
    .map((e) => [e.path, hash(e.bytes)] as const)
    .sort((x, y) => compareText(x[0], y[0]));
  // 证据元数据含已由 assess 核验的文件散列；所有原始资产（含审核字段）均按字节固定。
  return {
    kind: "testops.exception.v1" as const,
    runId: a.run.id,
    bindingDigest: hash(
      canonicalJson({
        domain: "testops.exception.v1",
        files,
        gate: a.gate,
        run: a.run,
      }),
    ),
    finishedAt: a.run.finishedAt,
    blockingChecks: a.gate.reasons,
    automatedGate: "blocked" as const,
    businessAcceptance: "not-assessed" as const,
  };
}
export type AuditContext = ReturnType<typeof exceptionContext>;
export function verifyException(
  ctx: AuditContext,
  bytes: Uint8Array,
  signature: string,
  pem: string,
  reviewer: string,
  now = Date.now(),
) {
  const parsed = parseAssetBytes(bytes, "record.json", "json");
  if (
    !parsed.ok ||
    !parsed.value ||
    typeof parsed.value !== "object" ||
    Array.isArray(parsed.value)
  )
    return reject();
  const r = parsed.value as Record<string, unknown>;
  const fields = [
    "kind",
    "runId",
    "bindingDigest",
    "reviewer",
    "reason",
    "scope",
    "risk",
    "timestamp",
    "followup",
    "checks",
  ];
  if (
    Object.keys(r).length !== fields.length ||
    !fields.every((k) => Object.hasOwn(r, k)) ||
    r.kind !== ctx.kind ||
    r.runId !== ctx.runId ||
    r.bindingDigest !== ctx.bindingDigest ||
    r.reviewer !== reviewer ||
    !["reviewer", "reason", "scope", "risk", "followup"].every(
      (k) =>
        typeof r[k] === "string" &&
        r[k].trim().length > 0 &&
        r[k].length <= 2048,
    ) ||
    !Array.isArray(r.checks) ||
    !r.checks.length ||
    !r.checks.every(
      (k: unknown) => typeof k === "string" && ctx.blockingChecks.includes(k),
    ) ||
    new Set(r.checks).size !== r.checks.length ||
    typeof r.timestamp !== "string" ||
    !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(r.timestamp)
  )
    return reject();
  const t = Date.parse(r.timestamp);
  if (
    !Number.isFinite(t) ||
    new Date(t).toISOString() !== r.timestamp ||
    t < Date.parse(ctx.finishedAt) ||
    t > now
  )
    return reject();
  if (
    !/^-----BEGIN PUBLIC KEY-----[\r\n]+[A-Za-z0-9+/=\r\n]+-----END PUBLIC KEY-----$/.test(
      pem.trim(),
    )
  )
    return reject();
  const key = createPublicKey(pem);
  const sig = Buffer.from(signature.trim(), "base64");
  if (
    key.asymmetricKeyType !== "ed25519" ||
    sig.length !== 64 ||
    sig.toString("base64") !== signature.trim() ||
    !verify(null, bytes, key, sig)
  )
    return reject();
  return {
    verified: true,
    runId: ctx.runId,
    bindingDigest: ctx.bindingDigest,
    recordDigest: hash(bytes),
    reviewer,
    keyFingerprint: hash(key.export({ format: "der", type: "spki" })),
    automatedGate: ctx.automatedGate,
    businessAcceptance: ctx.businessAcceptance,
  };
}
