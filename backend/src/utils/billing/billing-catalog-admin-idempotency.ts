import { createHash } from "node:crypto";
import type { BillingPeriod, BillingPlanKind, BillingPriceKind } from "../../constants/billing-catalog";
import type { BillingCatalogAdminOperation } from "../../constants/billing-catalog-admin";
import { AppError } from "../../errors/app-error";
import { normalizeDecimalString } from "../money-decimal";

const ADMIN_REQUEST_PAYLOAD_MISMATCH = "BILLING_ADMIN_REQUEST_PAYLOAD_MISMATCH";

const digestHex = (payload: Record<string, unknown>): string =>
  createHash("sha256").update(JSON.stringify(payload)).digest("hex");

const normalizeUuid = (value: string | null | undefined): string | null => {
  if (value == null) {
    return null;
  }
  return value.trim().toUpperCase();
};

const toInstantMs = (value: Date | string): number => new Date(value).getTime();

const throwPayloadMismatch = (): never => {
  throw new AppError(
    409,
    ADMIN_REQUEST_PAYLOAD_MISMATCH,
    "La clave de idempotencia administrativa ya existe con condiciones distintas.",
  );
};

export const computeCatalogAdminDigest = (
  operation: BillingCatalogAdminOperation,
  payload: Record<string, unknown>,
): string => digestHex({ operation, ...payload });

export const computeCreatePlanDigest = (input: {
  planCode: string;
  displayName: string;
  description?: string | null;
  marketingBadge?: string | null;
  marketingDrive?: string | null;
  marketingDescription?: string | null;
  marketingFeatures?: string[] | null;
  planKind?: BillingPlanKind;
  sortOrder?: number;
  isActive?: boolean;
}): string =>
  computeCatalogAdminDigest("CREATE_PLAN", {
    planCode: input.planCode.trim().toUpperCase(),
    displayName: input.displayName.trim(),
    description: input.description?.trim() || null,
    marketingBadge: input.marketingBadge?.trim() || null,
    marketingDrive: input.marketingDrive?.trim() || null,
    marketingDescription: input.marketingDescription?.trim() || null,
    marketingFeatures: input.marketingFeatures?.length ? input.marketingFeatures : null,
    planKind: input.planKind ?? "STANDARD",
    sortOrder: input.sortOrder ?? 0,
    isActive: input.isActive !== false,
  });

export const computeUpdatePlanDigest = (
  planId: string,
  input: Record<string, unknown>,
): string =>
  computeCatalogAdminDigest("UPDATE_PLAN", {
    planId: normalizeUuid(planId),
    patch: input,
  });

export const computeCreateTierDigest = (
  planId: string,
  input: {
    tierCode: string;
    displayName: string;
    seatMin: number;
    seatMax: number | null;
    sortOrder?: number;
    isActive?: boolean;
  },
): string =>
  computeCatalogAdminDigest("CREATE_TIER", {
    planId: normalizeUuid(planId),
    tierCode: input.tierCode.trim().toUpperCase(),
    displayName: input.displayName.trim(),
    seatMin: input.seatMin,
    seatMax: input.seatMax,
    sortOrder: input.sortOrder ?? 0,
    isActive: input.isActive !== false,
  });

export const computeUpdateTierDigest = (
  tierId: string,
  input: Record<string, unknown>,
): string =>
  computeCatalogAdminDigest("UPDATE_TIER", {
    tierId: normalizeUuid(tierId),
    patch: input,
  });

export const computePublishPriceDigest = (input: {
  billingPlanTierId: string;
  amount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  effectiveFrom: Date;
  effectiveTo: Date | null;
}): string =>
  computeCatalogAdminDigest("PUBLISH_PRICE", {
    billingPlanTierId: normalizeUuid(input.billingPlanTierId),
    amount: normalizeDecimalString(input.amount) ?? input.amount.trim(),
    currency: input.currency.trim().toUpperCase(),
    billingPeriod: input.billingPeriod,
    priceKind: input.priceKind,
    effectiveFromMs: toInstantMs(input.effectiveFrom),
    effectiveToMs: input.effectiveTo ? toInstantMs(input.effectiveTo) : null,
  });

export const assertCatalogAdminDigestMatch = (
  existingDigest: string,
  expectedDigest: string,
): void => {
  if (existingDigest.toLowerCase() !== expectedDigest.toLowerCase()) {
    throwPayloadMismatch();
  }
};