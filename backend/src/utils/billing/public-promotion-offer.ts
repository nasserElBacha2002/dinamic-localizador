import {
  BILLING_LAUNCH_INCLUDED_SEAT_MAX,
  BILLING_LAUNCH_INCLUDED_SEAT_MIN,
  BILLING_LAUNCH_TIER_CODE,
} from "../../constants/billing-launch-plan";
import { AppError } from "../../errors/app-error";
import { billingPlanPriceRepository } from "../../repositories/billing/billing-plan-price.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import type { ValidatedPublicCommercialOffer } from "./public-commercial-offer";

export const resolvePromotionPlanCommercialOffer = async (input: {
  billingPlanId: string;
  referenceMonthlyAmount: string;
  referenceCurrency: string;
  at?: Date;
}): Promise<ValidatedPublicCommercialOffer & { isPromotionOffering: true }> => {
  const at = input.at ?? new Date();
  const plan = await billingPlanRepository.findById(input.billingPlanId);
  if (!plan?.isActive) {
    throw new AppError(503, "PUBLIC_PROMOTION_OFFER_UNAVAILABLE", "La promoción no está disponible.");
  }
  const tiers = await billingPlanTierRepository.listByPlanId(plan.id);
  const tier = tiers.find((row) => row.tierCode === BILLING_LAUNCH_TIER_CODE && row.isActive);
  if (!tier) {
    throw new AppError(503, "PUBLIC_PROMOTION_OFFER_UNAVAILABLE", "La promoción no está disponible.");
  }
  const price = await billingPlanPriceRepository.findActiveAt({
    billingPlanTierId: tier.id,
    currency: input.referenceCurrency,
    billingPeriod: "MONTHLY",
    priceKind: "REGULAR",
    at,
  });
  if (!price) {
    throw new AppError(503, "PUBLIC_PROMOTION_OFFER_UNAVAILABLE", "La promoción no está disponible.");
  }
  return {
    billingPlanId: plan.id,
    billingPlanTierId: tier.id,
    billingPlanPriceId: price.id,
    planDisplayName: plan.displayName,
    tierDisplayName: tier.displayName,
    agreedAmount: input.referenceMonthlyAmount,
    currency: input.referenceCurrency,
    billingPeriod: "MONTHLY",
    priceKind: "REGULAR",
    seatMin: BILLING_LAUNCH_INCLUDED_SEAT_MIN,
    seatMax: BILLING_LAUNCH_INCLUDED_SEAT_MAX,
    validatedAt: at,
    isPromotionOffering: true,
  };
};