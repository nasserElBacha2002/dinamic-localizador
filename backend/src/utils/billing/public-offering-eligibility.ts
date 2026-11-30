import { AppError } from "../../errors/app-error";
import { billingPlanPriceRepository } from "../../repositories/billing/billing-plan-price.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import type { BillingPlan } from "../../types/billing-catalog";
import { selectPublicCatalogPriceOptions } from "./public-catalog-price-selection";

/**
 * CUSTOM plans may be offered publicly without tiers or catalog prices (contact-sales only).
 * STANDARD plans require at least one active tier with a currently public price option.
 */
export const assertPlanEligibleForPublicNewSubscription = async (
  plan: Pick<BillingPlan, "id" | "planKind">,
  at: Date = new Date(),
): Promise<void> => {
  if (plan.planKind === "CUSTOM") {
    return;
  }
  if (plan.planKind !== "STANDARD") {
    return;
  }

  const tiers = await billingPlanTierRepository.listByPlanId(plan.id);
  for (const tier of tiers) {
    if (!tier.isActive) {
      continue;
    }
    const prices = await billingPlanPriceRepository.listByTierId(tier.id);
    const activePrices = selectPublicCatalogPriceOptions(prices, at);
    if (activePrices.length > 0) {
      return;
    }
  }

  throw new AppError(
    409,
    "BILLING_PUBLIC_OFFERING_INCOMPLETE",
    "Para ofertar un plan estándar necesitás al menos un escalón activo con precio vigente.",
  );
};