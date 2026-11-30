import type {
  BillingPlan,
  BillingPlanPrice,
  BillingPlanTier,
} from "../../types/billing-catalog";
import { BILLING_CATALOG_ADMIN_REPLAY_SNAPSHOT_MISSING } from "../../constants/billing-catalog-admin";
import { AppError } from "../../errors/app-error";
import { billingCatalogAdminRequestRepository } from "../../repositories/billing/billing-catalog-admin-request.repository";
import { assertCatalogAdminDigestMatch } from "./billing-catalog-admin-idempotency";

const asPlan = (value: Record<string, unknown>): BillingPlan => ({
  id: String(value.id),
  planCode: String(value.planCode),
  displayName: String(value.displayName),
  description: value.description == null ? null : String(value.description),
  planKind: String(value.planKind) as BillingPlan["planKind"],
  sortOrder: Number(value.sortOrder),
  isActive: Boolean(value.isActive),
  isPublicForNewSubscription: Boolean(value.isPublicForNewSubscription),
  marketingBadge: value.marketingBadge == null ? null : String(value.marketingBadge),
  marketingDrive: value.marketingDrive == null ? null : String(value.marketingDrive),
  marketingDescription:
    value.marketingDescription == null ? null : String(value.marketingDescription),
  marketingFeatures: Array.isArray(value.marketingFeatures)
    ? value.marketingFeatures.map((row) => String(row))
    : [],
  createdAt: String(value.createdAt),
  updatedAt: String(value.updatedAt),
});

const asTier = (value: Record<string, unknown>): BillingPlanTier => ({
  id: String(value.id),
  billingPlanId: String(value.billingPlanId),
  tierCode: String(value.tierCode),
  displayName: String(value.displayName),
  seatMin: Number(value.seatMin),
  seatMax: value.seatMax == null ? null : Number(value.seatMax),
  sortOrder: Number(value.sortOrder),
  isActive: Boolean(value.isActive),
  createdAt: String(value.createdAt),
  updatedAt: String(value.updatedAt),
});

const asPrice = (value: Record<string, unknown>): BillingPlanPrice => ({
  id: String(value.id),
  billingPlanTierId: String(value.billingPlanTierId),
  amount: String(value.amount),
  currency: String(value.currency),
  billingPeriod: String(value.billingPeriod) as BillingPlanPrice["billingPeriod"],
  priceKind: String(value.priceKind) as BillingPlanPrice["priceKind"],
  effectiveFrom: String(value.effectiveFrom),
  effectiveTo: value.effectiveTo == null ? null : String(value.effectiveTo),
  createdAt: String(value.createdAt),
});

export const serializeCatalogAdminReplaySnapshot = (
  entity: BillingPlan | BillingPlanTier | BillingPlanPrice,
): string => JSON.stringify(entity);

export const parseCatalogAdminReplaySnapshot = (
  entityType: string,
  snapshotJson: string,
): BillingPlan | BillingPlanTier | BillingPlanPrice => {
  const parsed = JSON.parse(snapshotJson) as Record<string, unknown>;
  switch (entityType) {
    case "billing_plan":
      return asPlan(parsed);
    case "billing_plan_tier":
      return asTier(parsed);
    case "billing_plan_price":
      return asPrice(parsed);
    default:
      throw new Error(`Unsupported catalog admin replay entity: ${entityType}`);
  }
};

export const assertCatalogAdminReplaySnapshotPresent = (resultSnapshot: string | null): void => {
  if (!resultSnapshot?.trim()) {
    throw new AppError(
      409,
      BILLING_CATALOG_ADMIN_REPLAY_SNAPSHOT_MISSING,
      "La clave de idempotencia existe pero no tiene snapshot de resultado para replay.",
    );
  }
};

export const loadCatalogAdminReplayByKey = async (
  adminRequestKey: string,
  digest: string,
): Promise<BillingPlan | BillingPlanTier | BillingPlanPrice | null> => {
  const row = await billingCatalogAdminRequestRepository.findByAdminRequestKey(adminRequestKey);
  if (!row) {
    return null;
  }
  assertCatalogAdminDigestMatch(row.idempotencyDigest, digest);
  assertCatalogAdminReplaySnapshotPresent(row.resultSnapshot);
  return parseCatalogAdminReplaySnapshot(row.entityType, row.resultSnapshot!);
};