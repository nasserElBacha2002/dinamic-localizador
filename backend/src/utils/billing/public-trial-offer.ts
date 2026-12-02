import { BILLING_TRIAL_PLAN_CODE, BILLING_TRIAL_TIER_CODE } from "../../constants/billing-trial";
import { AppError } from "../../errors/app-error";
import { billingPlanPriceRepository } from "../../repositories/billing/billing-plan-price.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import type { ValidatedPublicCommercialOffer } from "./public-commercial-offer";

export const resolveConfiguredPublicTrialOffer = async (
  at: Date = new Date(),
): Promise<ValidatedPublicCommercialOffer & { isTrialOffering: true }> => {
  const plan = await billingPlanRepository.findByCode(BILLING_TRIAL_PLAN_CODE);
  if (!plan?.isActive || plan.isPublicForNewSubscription) {
    throw new AppError(
      503,
      "PUBLIC_TRIAL_OFFER_UNAVAILABLE",
      "La oferta de prueba no está disponible.",
    );
  }
  const tiers = await billingPlanTierRepository.listByPlanId(plan.id);
  const tier = tiers.find((row) => row.tierCode === BILLING_TRIAL_TIER_CODE && row.isActive);
  if (!tier) {
    throw new AppError(503, "PUBLIC_TRIAL_OFFER_UNAVAILABLE", "La oferta de prueba no está disponible.");
  }
  const price = await billingPlanPriceRepository.findActiveAt({
    billingPlanTierId: tier.id,
    currency: "USD",
    billingPeriod: "MONTHLY",
    priceKind: "PROMOTIONAL",
    at,
  });
  if (!price) {
    throw new AppError(503, "PUBLIC_TRIAL_OFFER_UNAVAILABLE", "La oferta de prueba no está disponible.");
  }
  return publicTrialOfferValidator.validatePublicTrialOfferSelection({
    billingPlanId: plan.id,
    billingPlanTierId: tier.id,
    billingPlanPriceId: price.id,
    at,
  });
};

export const publicTrialOfferValidator = {
  async validatePublicTrialOfferSelection(input: {
    billingPlanId: string;
    billingPlanTierId: string;
    billingPlanPriceId: string;
    at?: Date;
  }): Promise<ValidatedPublicCommercialOffer & { isTrialOffering: true }> {
    const at = input.at ?? new Date();
    const plan = await billingPlanRepository.findById(input.billingPlanId);
    if (!plan || plan.planCode !== BILLING_TRIAL_PLAN_CODE) {
      throw new AppError(
        400,
        "PUBLIC_TRIAL_PLAN_INVALID",
        "La selección comercial no corresponde a la prueba gratuita.",
      );
    }
    const tier = await billingPlanTierRepository.findById(input.billingPlanTierId);
    if (!tier || tier.billingPlanId !== plan.id || tier.tierCode !== BILLING_TRIAL_TIER_CODE) {
      throw new AppError(400, "PUBLIC_TRIAL_TIER_INVALID", "El escalón de prueba no es válido.");
    }
    const price = await billingPlanPriceRepository.findById(input.billingPlanPriceId);
    if (!price || price.billingPlanTierId !== tier.id) {
      throw new AppError(400, "PUBLIC_TRIAL_PRICE_INVALID", "El precio de prueba no es válido.");
    }
    const active = await billingPlanPriceRepository.findActiveAt({
      billingPlanTierId: tier.id,
      currency: price.currency,
      billingPeriod: price.billingPeriod,
      priceKind: price.priceKind,
      at,
    });
    if (!active || active.id !== price.id) {
      throw new AppError(409, "PUBLIC_TRIAL_PRICE_NOT_CURRENT", "El precio de prueba ya no está vigente.");
    }

    return {
      billingPlanId: plan.id,
      billingPlanTierId: tier.id,
      billingPlanPriceId: price.id,
      planDisplayName: plan.displayName,
      tierDisplayName: tier.displayName,
      agreedAmount: price.amount,
      currency: price.currency,
      billingPeriod: price.billingPeriod,
      priceKind: price.priceKind,
      seatMin: tier.seatMin,
      seatMax: tier.seatMax,
      validatedAt: at,
      isTrialOffering: true,
    };
  },
};