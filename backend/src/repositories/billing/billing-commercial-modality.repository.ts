import sql from "mssql";
import type { BillingPeriod, BillingPriceKind } from "../../constants/billing-catalog";
import type { BillingContractKind } from "../../constants/billing-contract-kind";
import type { CommercialBenefitKind } from "../../constants/billing-commercial-benefit";
import { getPool } from "../../database/connection";
import type { BillingCompanyExemption } from "../../types/billing-company-exemption";
import type { BillingSubscription } from "../../types/billing-subscription";
import type { BillingSubscriptionTerm } from "../../types/billing-subscription";
import { normalizeDecimalString } from "../../utils/money-decimal";
import { billingSubscriptionRepository } from "./billing-subscription.repository";
import { billingSubscriptionTermRepository } from "./billing-subscription-term.repository";

const toIso = (value: Date | string): string =>
  value instanceof Date ? value.toISOString() : new Date(value).toISOString();

const mapTermRow = (row: Record<string, unknown>): BillingSubscriptionTerm => ({
  id: String(row.id),
  billingSubscriptionId: String(row.billing_subscription_id),
  agreedAmount: normalizeDecimalString(String(row.agreed_amount)) ?? "0",
  currency: String(row.currency),
  billingPeriod: String(row.billing_period) as BillingPeriod,
  priceKind: String(row.price_kind) as BillingPriceKind,
  seatMin: Number(row.seat_min),
  seatMax: row.seat_max == null ? null : Number(row.seat_max),
  billingPlanId: row.billing_plan_id == null ? null : String(row.billing_plan_id),
  billingPlanTierId: row.billing_plan_tier_id == null ? null : String(row.billing_plan_tier_id),
  billingPlanPriceId: row.billing_plan_price_id == null ? null : String(row.billing_plan_price_id),
  effectiveFrom: toIso(row.effective_from as Date | string),
  effectiveTo: row.effective_to == null ? null : toIso(row.effective_to as Date | string),
  cancelledAt: row.cancelled_at == null ? null : toIso(row.cancelled_at as Date | string),
  commercialReference: row.commercial_reference == null ? null : String(row.commercial_reference),
  commercialBenefitKind:
    row.commercial_benefit_kind == null
      ? null
      : (String(row.commercial_benefit_kind) as CommercialBenefitKind),
  commercialBenefitBaseAmount:
    row.commercial_benefit_base_amount == null
      ? null
      : normalizeDecimalString(String(row.commercial_benefit_base_amount)),
  commercialBenefitDiscountPercent:
    row.commercial_benefit_discount_percent == null
      ? null
      : normalizeDecimalString(String(row.commercial_benefit_discount_percent)),
  commercialBenefitDiscountAmount:
    row.commercial_benefit_discount_amount == null
      ? null
      : normalizeDecimalString(String(row.commercial_benefit_discount_amount)),
  commercialBenefitReason:
    row.commercial_benefit_reason == null ? null : String(row.commercial_benefit_reason),
  contractKind:
    row.contract_kind == null ? null : (String(row.contract_kind) as BillingContractKind),
  createdByUserId: row.created_by_user_id == null ? null : String(row.created_by_user_id),
  adminRequestKey: row.admin_request_key == null ? null : String(row.admin_request_key),
  adminRequestIdempotencyDigest:
    row.admin_request_idempotency_digest == null
      ? null
      : String(row.admin_request_idempotency_digest),
  createdAt: toIso(row.created_at as Date | string),
});

const trialTermParentSubscriptionPredicates = `
  AND s.subscription_status = N'ACTIVE'
  AND s.ended_at IS NULL
  AND s.effective_from <= @at
  AND (s.effective_to IS NULL OR s.effective_to > @at)
`;

export const billingCommercialModalityRepository = {
  async hasTrialContractHistory(
    companyId: string,
    transaction: sql.Transaction | null,
  ): Promise<boolean> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request.input("companyId", sql.UniqueIdentifier, companyId).query(`
        SELECT 1 AS found
        WHERE EXISTS (
          SELECT 1
          FROM dbo.billing_subscription_terms t
          INNER JOIN dbo.billing_subscriptions s ON s.id = t.billing_subscription_id
          WHERE s.company_id = @companyId
            AND t.contract_kind = N'STANDARD_TRIAL'
        )
      `);
    return Boolean(result.recordset[0]);
  },
  async findActiveTrialTerm(
    companyId: string,
    at: Date,
    transaction: sql.Transaction | null,
  ): Promise<{ term: BillingSubscriptionTerm; subscription: BillingSubscription } | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("at", sql.DateTime2, at)
      .query(`
        SELECT TOP 1 t.*
        FROM dbo.billing_subscription_terms t
        INNER JOIN dbo.billing_subscriptions s ON s.id = t.billing_subscription_id
        WHERE s.company_id = @companyId
          ${trialTermParentSubscriptionPredicates}
          AND t.contract_kind = N'STANDARD_TRIAL'
          AND t.effective_from <= @at
          AND t.effective_to IS NOT NULL
          AND t.effective_to > @at
          AND t.cancelled_at IS NULL
        ORDER BY t.effective_from DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      return null;
    }
    const subscription = await billingSubscriptionRepository.findById(
      String(row.billing_subscription_id),
      transaction ?? undefined,
    );
    if (!subscription || subscription.subscriptionStatus !== "ACTIVE") {
      return null;
    }
    const term = mapTermRow(row);
    return { term, subscription };
  },

  async findMostRecentExpiredTrialTerm(
    companyId: string,
    at: Date,
    transaction: sql.Transaction | null,
  ): Promise<BillingSubscriptionTerm | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("at", sql.DateTime2, at)
      .query(`
        SELECT TOP 1 t.*
        FROM dbo.billing_subscription_terms t
        INNER JOIN dbo.billing_subscriptions s ON s.id = t.billing_subscription_id
        WHERE s.company_id = @companyId
          ${trialTermParentSubscriptionPredicates}
          AND t.contract_kind = N'STANDARD_TRIAL'
          AND t.effective_to IS NOT NULL
          AND t.effective_to <= @at
          AND t.cancelled_at IS NULL
          AND NOT EXISTS (
            SELECT 1
            FROM dbo.billing_subscription_terms t2
            INNER JOIN dbo.billing_subscriptions s2 ON s2.id = t2.billing_subscription_id
            WHERE s2.company_id = @companyId
              AND s2.subscription_status = N'ACTIVE'
              AND s2.ended_at IS NULL
              AND s2.effective_from <= @at
              AND (s2.effective_to IS NULL OR s2.effective_to > @at)
              AND t2.contract_kind = N'STANDARD_TRIAL'
              AND t2.effective_from <= @at
              AND t2.effective_to IS NOT NULL
              AND t2.effective_to > @at
              AND t2.cancelled_at IS NULL
          )
        ORDER BY t.effective_to DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    return row ? mapTermRow(row) : null;
  },

  async findPaidActiveSubscriptionAt(
    companyId: string,
    at: Date,
    transaction: sql.Transaction | null,
  ): Promise<{ subscription: BillingSubscription; term: BillingSubscriptionTerm } | null> {
    const subscription = await billingSubscriptionRepository.findVigentByCompanyIdInTransaction(
      transaction,
      companyId,
      at,
    );
    if (!subscription || subscription.subscriptionStatus !== "ACTIVE") {
      return null;
    }
    const term = await billingSubscriptionTermRepository.findActiveAtInTransaction(
      transaction,
      subscription.id,
      at,
    );
    if (!term || term.contractKind === "STANDARD_TRIAL") {
      return null;
    }
    return { subscription, term };
  },

  async findVigentTemporaryExemption(
    companyId: string,
    at: Date,
    transaction: sql.Transaction | null,
  ): Promise<BillingCompanyExemption | null> {
    const request = transaction ? new sql.Request(transaction) : getPool().request();
    const result = await request
      .input("companyId", sql.UniqueIdentifier, companyId)
      .input("at", sql.DateTime2, at)
      .query(`
        SELECT TOP 1 *
        FROM dbo.billing_company_exemptions
        WHERE company_id = @companyId
          AND is_permanent = 0
          AND expires_at IS NOT NULL
          AND expires_at > @at
        ORDER BY expires_at DESC
      `);
    const row = result.recordset[0] as Record<string, unknown> | undefined;
    if (!row) {
      return null;
    }
    return {
      id: String(row.id),
      companyId: String(row.company_id),
      exemptionReason: String(row.exemption_reason),
      isPermanent: Boolean(row.is_permanent),
      expiresAt: row.expires_at ? toIso(row.expires_at as Date | string) : null,
      createdSource: String(row.created_source),
      createdByUserId: row.created_by_user_id ? String(row.created_by_user_id) : null,
      createdAt: toIso(row.created_at as Date | string),
      updatedAt: toIso(row.updated_at as Date | string),
    };
  },
};