import { randomUUID } from "node:crypto";
import sql from "mssql";
import { getPool } from "../database/connection";

/** Seeds an ACTIVE subscription + open term for promotion adhesion integration tests. */
export async function seedActiveBillingSubscription(input: {
  subscriptionId?: string;
  companyId: string;
  billingPlanId: string;
  effectiveFrom?: string;
}): Promise<{ subscriptionId: string; termId: string }> {
  const subscriptionId = input.subscriptionId ?? randomUUID();
  const termId = randomUUID();
  const effectiveFrom = input.effectiveFrom ?? "2027-01-01";
  const pool = getPool();
  await pool
    .request()
    .input("subscriptionId", sql.UniqueIdentifier, subscriptionId)
    .input("companyId", sql.UniqueIdentifier, input.companyId)
    .input("planId", sql.UniqueIdentifier, input.billingPlanId)
    .input("termId", sql.UniqueIdentifier, termId)
    .input("effectiveFrom", sql.Date, effectiveFrom)
    .query(`
      INSERT INTO dbo.billing_subscriptions (
        id, company_id, billing_plan_id, subscription_status, effective_from
      )
      VALUES (@subscriptionId, @companyId, @planId, N'ACTIVE', @effectiveFrom);

      INSERT INTO dbo.billing_subscription_terms (
        id, billing_subscription_id, billing_plan_id, agreed_amount, currency, billing_period,
        price_kind, seat_min, seat_max, effective_from, contract_kind
      )
      VALUES (
        @termId, @subscriptionId, @planId, 300.000000, N'USD', N'MONTHLY', N'REGULAR',
        1, NULL, @effectiveFrom, N'STANDARD_PAID'
      );
    `);
  return { subscriptionId, termId };
}