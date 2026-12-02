import type sql from "mssql";
import type { BillingCatalogAdminOperation } from "../../constants/billing-catalog-admin";
import { AppError } from "../../errors/app-error";
import { billingCatalogAdminRequestRepository } from "../../repositories/billing/billing-catalog-admin-request.repository";
import { platformAuditRepository } from "../../repositories/companies/platform-audit.repository";
import type {
  BillingPlan,
  BillingPlanPrice,
  BillingPlanTier,
} from "../../types/billing-catalog";
import { sanitizeAuditPayload } from "../audit-sanitize";
import { assertCatalogAdminDigestMatch } from "./billing-catalog-admin-idempotency";
import {
  assertCatalogAdminReplaySnapshotPresent,
  loadCatalogAdminReplayByKey,
  parseCatalogAdminReplaySnapshot,
  serializeCatalogAdminReplaySnapshot,
} from "./billing-catalog-admin-replay";

export type BillingCatalogAdminMutationContext = {
  actorUserId: string;
  adminRequestKey: string;
};

export type BillingCatalogAdminFinalizeInput = {
  operation: BillingCatalogAdminOperation;
  digest: string;
  entityType: "billing_plan" | "billing_plan_tier" | "billing_plan_price";
  entityId: string;
  action: string;
  previousData: Record<string, unknown> | null;
  newData: Record<string, unknown>;
  resultEntity: BillingPlan | BillingPlanTier | BillingPlanPrice;
};

export const resolveCatalogAdminIdempotentReplay = async <
  T extends BillingPlan | BillingPlanTier | BillingPlanPrice,
>(
  transaction: sql.Transaction,
  input: {
    admin: BillingCatalogAdminMutationContext;
    digest: string;
  },
): Promise<T | null> => {
  const adminRequestKey = input.admin.adminRequestKey.trim();
  const existing = await billingCatalogAdminRequestRepository.findByAdminRequestKey(
    adminRequestKey,
    transaction,
  );
  if (!existing) {
    return null;
  }

  assertCatalogAdminDigestMatch(existing.idempotencyDigest, input.digest);
  assertCatalogAdminReplaySnapshotPresent(existing.resultSnapshot);
  return parseCatalogAdminReplaySnapshot(existing.entityType, existing.resultSnapshot!) as T;
};

export const finalizeCatalogAdminMutation = async (
  transaction: sql.Transaction,
  input: BillingCatalogAdminFinalizeInput & BillingCatalogAdminMutationContext,
): Promise<void> => {
  const adminRequestKey = input.adminRequestKey.trim();
  const preExisting = await billingCatalogAdminRequestRepository.findByAdminRequestKey(
    adminRequestKey,
    transaction,
  );
  if (preExisting) {
    assertCatalogAdminDigestMatch(preExisting.idempotencyDigest, input.digest);
    throw new AppError(
      409,
      "BILLING_CATALOG_ADMIN_REQUEST_EXISTS",
      "La clave de idempotencia administrativa ya fue utilizada.",
    );
  }

  await billingCatalogAdminRequestRepository.insertInTransaction(transaction, {
    adminRequestKey,
    operation: input.operation,
    idempotencyDigest: input.digest,
    entityType: input.entityType,
    entityId: input.entityId,
    resultSnapshot: serializeCatalogAdminReplaySnapshot(input.resultEntity),
  });

  const previousData = sanitizeAuditPayload(input.previousData);
  const newData = sanitizeAuditPayload(input.newData);
  await platformAuditRepository.log(
    {
      userId: input.actorUserId,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId,
      result: "SUCCESS",
      previousData: previousData ? JSON.stringify(previousData) : null,
      newData: newData ? JSON.stringify(newData) : null,
    },
    transaction,
  );
};

export const recoverCatalogAdminIdempotentReplay = async <
  T extends BillingPlan | BillingPlanTier | BillingPlanPrice,
>(
  admin: BillingCatalogAdminMutationContext,
  digest: string,
  error: unknown,
): Promise<T | null> => {
  if (!(error instanceof AppError) || error.code !== "BILLING_CATALOG_ADMIN_REQUEST_EXISTS") {
    return null;
  }
  const replay = await loadCatalogAdminReplayByKey(admin.adminRequestKey, digest);
  return replay as T | null;
};