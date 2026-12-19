import { createHash } from "node:crypto";
import { assertIdempotencyKey } from "./billing-commercial-promotion-policy";

const MAX_LEN = 128;

/** Deterministic adhesion-scoped idempotency keys that always fit NVARCHAR(128). */
export const derivePromotionAdhesionIdempotencyKey = (
  prefix: string,
  parts: readonly string[],
): string => {
  const body = parts.join("\u001f");
  const candidate = `${prefix}:${body}`;
  if (candidate.length <= MAX_LEN && !/\s/.test(candidate)) {
    return assertIdempotencyKey(candidate);
  }
  const digest = createHash("sha256").update(candidate, "utf8").digest("hex");
  const shortened = `${prefix}:${digest}`;
  return assertIdempotencyKey(shortened);
};