import type { BillingPeriod, BillingPriceKind } from "../../constants/billing-catalog";
import { BILLING_TRIAL_PLAN_CODE } from "../../constants/billing-trial";
import { AppError } from "../../errors/app-error";
import { billingPlanPriceRepository } from "../../repositories/billing/billing-plan-price.repository";
import { billingPlanTierRepository } from "../../repositories/billing/billing-plan-tier.repository";
import { billingPlanRepository } from "../../repositories/billing/billing-plan.repository";
import { normalizeDecimalString } from "../../utils/money-decimal";

export type ValidatedPublicCommercialOffer = {
  billingPlanId: string;
  planDisplayName: string;
  billingPlanTierId: string;
  tierDisplayName: string;
  billingPlanPriceId: string;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  seatMin: number;
  seatMax: number | null;
  validatedAt: Date;
};

const isCatalogPriceEffectiveAt = (
  effectiveFrom: string,
  effectiveTo: string | null,
  at: Date,
): boolean => {
  const from = new Date(effectiveFrom);
  const to = effectiveTo ? new Date(effectiveTo) : null;
  return from.getTime() <= at.getTime() && (to === null || to.getTime() > at.getTime());
};

export const publicCommercialOfferValidator = {
  validatePublicCommercialOfferSelection: async (input: {
    billingPlanId: string;
    billingPlanTierId: string;
    billingPlanPriceId: string;
    at?: Date;
  }): Promise<ValidatedPublicCommercialOffer> => validatePublicCommercialOfferSelection(input),
};

export const validatePublicCommercialOfferSelection = async (input: {
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
  at?: Date;
}): Promise<ValidatedPublicCommercialOffer> => {
  const at = input.at ?? new Date();

  const plan = await billingPlanRepository.findById(input.billingPlanId);
  if (!plan || !plan.isActive) {
    throw new AppError(404, "PUBLIC_OFFER_PLAN_UNAVAILABLE", "El plan seleccionado ya no está disponible.");
  }
  if (
    !plan.isPublicForNewSubscription ||
    plan.planKind === "CUSTOM" ||
    plan.planCode === BILLING_TRIAL_PLAN_CODE
  ) {
    throw new AppError(409, "PUBLIC_OFFER_PLAN_UNAVAILABLE", "El plan seleccionado no está disponible para contratación pública.");
  }

  const tier = await billingPlanTierRepository.findById(input.billingPlanTierId);
  if (!tier || !tier.isActive || tier.billingPlanId !== plan.id) {
    throw new AppError(409, "PUBLIC_OFFER_TIER_UNAVAILABLE", "El escalón seleccionado ya no está disponible.");
  }

  const price = await billingPlanPriceRepository.findById(input.billingPlanPriceId);
  if (!price || price.billingPlanTierId !== tier.id) {
    throw new AppError(409, "PUBLIC_OFFER_PRICE_UNAVAILABLE", "La condición de precio seleccionada ya no está disponible.");
  }

  if (!isCatalogPriceEffectiveAt(price.effectiveFrom, price.effectiveTo, at)) {
    throw new AppError(
      409,
      "PUBLIC_OFFER_PRICE_CHANGED",
      "Las condiciones comerciales cambiaron. Revisá el plan y confirmá de nuevo.",
    );
  }

  const agreedAmount = normalizeDecimalString(price.amount);
  if (!agreedAmount) {
    throw new AppError(409, "PUBLIC_OFFER_PRICE_UNAVAILABLE", "La condición de precio seleccionada no es válida.");
  }

  return {
    billingPlanId: plan.id,
    planDisplayName: plan.displayName,
    billingPlanTierId: tier.id,
    tierDisplayName: tier.displayName,
    billingPlanPriceId: price.id,
    agreedAmount,
    currency: price.currency,
    billingPeriod: price.billingPeriod,
    priceKind: price.priceKind,
    seatMin: tier.seatMin,
    seatMax: tier.seatMax,
    validatedAt: at,
  };
};