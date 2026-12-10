import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifyException, type AuditContext } from "./index.js";
const ctx: AuditContext = {
  kind: "testops.exception.v1",
  runId: "fixture",
  bindingDigest: "sha256:test",
  finishedAt: "2025-01-01T00:00:00.000Z",
  blockingChecks: ["policy:threshold"],
  automatedGate: "blocked",
  businessAcceptance: "not-assessed",
};
const record = {
  kind: ctx.kind,
  runId: ctx.runId,
  bindingDigest: ctx.bindingDigest,
  reviewer: "synthetic-reviewer",
  reason: "测试原因",
  scope: "测试范围",
  risk: "测试风险",
  timestamp: ctx.finishedAt,
  followup: "测试后续",
  checks: ctx.blockingChecks,
};
const keys = generateKeyPairSync("ed25519");
const pem = keys.publicKey.export({ format: "pem", type: "spki" }).toString();
function signed(value: unknown) {
  const bytes = Buffer.from(JSON.stringify(value));
  return { bytes, sig: sign(null, bytes, keys.privateKey).toString("base64") };
}
describe("人工例外审计不改变门禁", () => {
  it("只回执经验证的审核人和摘要，不传播敏感描述", () => {
    const { bytes, sig } = signed(record);
    const result = verifyException(ctx, bytes, sig, pem, record.reviewer);
    expect(result).toMatchObject({
      verified: true,
      automatedGate: "blocked",
      businessAcceptance: "not-assessed",
    });
    expect(result).not.toHaveProperty("reason");
    expect(() => verifyException(ctx, bytes, sig, pem, "another")).toThrow();
    expect(() =>
      verifyException(
        { ...ctx, bindingDigest: "changed" },
        bytes,
        sig,
        pem,
        record.reviewer,
      ),
    ).toThrow();
    expect(() =>
      verifyException(
        ctx,
        Buffer.concat([bytes, Buffer.from("\n")]),
        sig,
        pem,
        record.reviewer,
      ),
    ).toThrow();
    const wrong = generateKeyPairSync("ed25519")
      .publicKey.export({ format: "pem", type: "spki" })
      .toString();
    expect(() =>
      verifyException(ctx, bytes, sig, wrong, record.reviewer),
    ).toThrow();
  });
  it.each([
    { risk: "" },
    { timestamp: "2024-01-01T00:00:00.000Z" },
    { timestamp: "2099-01-01T00:00:00.000Z" },
    { checks: [] },
    { checks: ["another"] },
    { checks: [...record.checks, ...record.checks] },
    { followup: undefined },
    { override: true },
  ])("拒绝无效签名记录 %o", (change) => {
    const { bytes, sig } = signed({ ...record, ...change });
    expect(() =>
      verifyException(ctx, bytes, sig, pem, record.reviewer),
    ).toThrow();
  });
});
