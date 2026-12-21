import { createHash } from "node:crypto";
import { AppError } from "../../errors/app-error";
import { BILLING_COMMERCIAL_PROMOTION_CONDITIONS_SCHEMA_VERSION } from "../../constants/billing-commercial-promotion";
import type { BillingCommercialPromotionConditionsSnapshot } from "../../types/billing-commercial-promotion";

const sortValue = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    return value.map((entry) => sortValue(entry));
  }
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return Object.fromEntries(entries.map(([key, entry]) => [key, sortValue(entry)]));
  }
  return value;
};

export const canonicalJson = (value: unknown): string => JSON.stringify(sortValue(value));

export const digestCanonicalJson = (value: unknown): string =>
  createHash("sha256").update(canonicalJson(value), "utf8").digest("hex");

export const digestPromotionSnapshot = (
  snapshot: BillingCommercialPromotionConditionsSnapshot,
): string => digestCanonicalJson(snapshot);

export const serializePromotionSnapshot = (
  snapshot: BillingCommercialPromotionConditionsSnapshot,
): { json: string; digest: string } => {
  const json = canonicalJson(snapshot);
  return { json, digest: digestCanonicalJson(snapshot) };
};

export const parseStoredPromotionSnapshot = (
  json: string,
  digest: string,
): BillingCommercialPromotionConditionsSnapshot => {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SNAPSHOT_INTEGRITY",
      "El snapshot de condiciones no es JSON válido.",
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SNAPSHOT_INTEGRITY",
      "El snapshot de condiciones es inválido.",
    );
  }
  const snapshot = parsed as BillingCommercialPromotionConditionsSnapshot;
  if (snapshot.schemaVersion !== BILLING_COMMERCIAL_PROMOTION_CONDITIONS_SCHEMA_VERSION) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SNAPSHOT_INTEGRITY",
      "La versión del snapshot de condiciones no está soportada.",
    );
  }
  const recomputed = digestPromotionSnapshot(snapshot);
  if (recomputed !== digest.trim().toLowerCase()) {
    throw new AppError(
      409,
      "BILLING_PROMOTION_SNAPSHOT_INTEGRITY",
      "El snapshot de condiciones no coincide con su huella.",
    );
  }
  return snapshot;
};
