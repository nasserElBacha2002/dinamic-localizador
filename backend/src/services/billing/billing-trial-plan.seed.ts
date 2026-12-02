import { randomUUID } from "node:crypto";
import sql from "mssql";
import {
  BILLING_TRIAL_PLAN_CODE,
  BILLING_TRIAL_TIER_CODE,
  defaultTrialSeatMax,
} from "../../constants/billing-trial";
import { getPool } from "../../database/connection";
import { billingPlanPriceRepository } from "../../repositories/billing/billing-plan-price.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import { seedBillingLaunchPlan } from "./billing-launch-plan.seed";

export type BillingTrialPlanSeedResult = {
  planId: string;
  tierId: string;
  priceId: string;
};

export const seedBillingTrialPlan = async (): Promise<BillingTrialPlanSeedResult> => {
  await seedBillingLaunchPlan();

  let plan = await billingPlanRepository.findByCode(BILLING_TRIAL_PLAN_CODE);
  if (!plan) {
    plan = await billingPlanRepository.insert({
      planCode: BILLING_TRIAL_PLAN_CODE,
      displayName: "Prueba gratuita Dinamic Operations",
      description: "Prueba de 15 días sin tarjeta. Solo por registro trial dedicado.",
      planKind: "STANDARD",
      sortOrder: 12,
      isActive: true,
      isPublicForNewSubscription: false,
    });
  }

  const tiers = await billingPlanTierRepository.listByPlanId(plan.id);
  let tier = tiers.find((row) => row.tierCode === BILLING_TRIAL_TIER_CODE && row.isActive);
  if (!tier) {
    tier = await billingPlanTierRepository.insert(plan.id, {
      tierCode: BILLING_TRIAL_TIER_CODE,
      displayName: "Prueba 15 días",
      seatMin: 1,
      seatMax: defaultTrialSeatMax(),
      sortOrder: 0,
      isActive: true,
    });
  }

  const at = new Date();
  const historicalAt = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  let price =
    (await billingPlanPriceRepository.findActiveAt({
      billingPlanTierId: tier.id,
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "PROMOTIONAL",
      at: historicalAt,
    })) ??
    (await billingPlanPriceRepository.findActiveAt({
      billingPlanTierId: tier.id,
      currency: "USD",
      billingPeriod: "MONTHLY",
      priceKind: "PROMOTIONAL",
      at,
    }));

  const promotionalFrom = new Date(Date.now() - 365 * 24 * 60 * 60 * 1000);
  if (!price) {
    const priceId = randomUUID();
    const pool = getPool();
    await pool
      .request()
      .input("id", sql.UniqueIdentifier, priceId)
      .input("tierId", sql.UniqueIdentifier, tier.id)
      .input("at", sql.DateTime2, promotionalFrom)
      .query(`
        INSERT INTO dbo.billing_plan_prices (
          id, billing_plan_tier_id, currency, billing_period,
          price_kind, amount, effective_from
        )
        VALUES (
          @id, @tierId, N'USD', N'MONTHLY', N'PROMOTIONAL', 0, @at
        )
      `);
    price = await billingPlanPriceRepository.findById(priceId);
  } else if (new Date(price.effectiveFrom).getTime() > historicalAt.getTime()) {
    const pool = getPool();
    await pool
      .request()
      .input("id", sql.UniqueIdentifier, price.id)
      .input("at", sql.DateTime2, promotionalFrom)
      .query(`
        UPDATE dbo.billing_plan_prices
        SET effective_from = @at
        WHERE id = @id
      `);
    price = await billingPlanPriceRepository.findById(price.id);
  }

  if (!price) {
    throw new Error("Failed to seed trial plan price");
  }

  return { planId: plan.id, tierId: tier.id, priceId: price.id };
};