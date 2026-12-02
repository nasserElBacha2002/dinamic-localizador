import {
  BILLING_TRIAL_PLAN_CODE,
  defaultTrialDurationDays,
  defaultTrialLocationMax,
  defaultTrialSeatMax,
  defaultTrialWhatsappDailyOutbounds,
  defaultTrialWhatsappDailyTurns,
  defaultTrialWhatsappWeeklyOutbounds,
  defaultTrialWhatsappWeeklyTurns,
} from "../../constants/billing-trial";
import type { BillingPlanCatalogEntry, BillingPlanPrice } from "../../types/billing-catalog";
import type {
  PublicCommercialCatalogPayload,
  PublicCommercialOfferKind,
  PublicCommercialPlanOffering,
  PublicCommercialPriceOption,
  PublicCommercialTierOffering,
  PublicCommercialTrialLimits,
} from "../../types/public-commercial-catalog";
import { selectPublicCatalogPriceOptions } from "./public-catalog-price-selection";

const mapPlanMarketing = (
  entry: BillingPlanCatalogEntry,
): Pick<
  PublicCommercialPlanOffering,
  "marketingBadge" | "marketingDrive" | "marketingDescription" | "marketingFeatures"
> => ({
  marketingBadge: entry.marketingBadge,
  marketingDrive: entry.marketingDrive,
  marketingDescription: entry.marketingDescription,
  marketingFeatures: entry.marketingFeatures,
});

const resolveOfferKind = (entry: BillingPlanCatalogEntry): PublicCommercialOfferKind => {
  if (entry.planCode === BILLING_TRIAL_PLAN_CODE) {
    return "TRIAL";
  }
  if (entry.planKind === "CUSTOM") {
    return "CUSTOM";
  }
  return "STANDARD";
};

const buildTrialLimits = (registrationAvailable: boolean): PublicCommercialTrialLimits => ({
  durationDays: defaultTrialDurationDays(),
  seatMax: defaultTrialSeatMax(),
  locationMax: defaultTrialLocationMax(),
  requiresPaymentMethod: false,
  whatsappDailyTurns: defaultTrialWhatsappDailyTurns(),
  whatsappWeeklyTurns: defaultTrialWhatsappWeeklyTurns(),
  whatsappDailyOutbounds: defaultTrialWhatsappDailyOutbounds(),
  whatsappWeeklyOutbounds: defaultTrialWhatsappWeeklyOutbounds(),
  registrationAvailable,
});

const mapPriceOption = (price: BillingPlanPrice): PublicCommercialPriceOption => ({
  priceId: price.id,
  amount: price.amount,
  currency: price.currency,
  billingPeriod: price.billingPeriod,
  priceKind: price.priceKind,
  promotional: price.priceKind === "PROMOTIONAL",
  effectiveTo: price.effectiveTo,
});

const buildStandardTiers = (entry: BillingPlanCatalogEntry, at: Date): PublicCommercialTierOffering[] => {
  const tiers: PublicCommercialTierOffering[] = [];
  for (const tier of entry.tiers) {
    if (!tier.isActive) {
      continue;
    }
    const activePrices = selectPublicCatalogPriceOptions(tier.prices, at);
    if (activePrices.length === 0) {
      continue;
    }

    const priceOptions = activePrices
      .map(mapPriceOption)
      .sort((a, b) => {
        if (a.billingPeriod !== b.billingPeriod) {
          return a.billingPeriod.localeCompare(b.billingPeriod);
        }
        if (a.currency !== b.currency) {
          return a.currency.localeCompare(b.currency);
        }
        if (a.promotional !== b.promotional) {
          return a.promotional ? -1 : 1;
        }
        return a.priceKind.localeCompare(b.priceKind);
      });

    tiers.push({
      tierId: tier.id,
      sortOrder: tier.sortOrder,
      displayName: tier.displayName,
      seatMin: tier.seatMin,
      seatMax: tier.seatMax,
      priceOptions,
    });
  }
  tiers.sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.seatMin - b.seatMin;
  });
  return tiers;
};

export const buildPublicCommercialCatalog = (
  entries: BillingPlanCatalogEntry[],
  at: Date = new Date(),
  options?: { trialRegistrationAvailable?: boolean },
): PublicCommercialCatalogPayload => {
  const plans: PublicCommercialPlanOffering[] = [];
  const trialRegistrationAvailable = options?.trialRegistrationAvailable === true;

  for (const entry of entries) {
    if (!entry.isActive || !entry.isPublicForNewSubscription) {
      continue;
    }

    const offerKind = resolveOfferKind(entry);
    if (entry.planKind === "CUSTOM" || offerKind === "TRIAL") {
      const tiers = offerKind === "TRIAL" ? buildStandardTiers(entry, at) : [];
      plans.push({
        planId: entry.id,
        planCode: entry.planCode,
        planKind: entry.planKind,
        offerKind,
        sortOrder: entry.sortOrder,
        displayName: entry.displayName,
        description: entry.description,
        ...mapPlanMarketing(entry),
        trialLimits: offerKind === "TRIAL" ? buildTrialLimits(trialRegistrationAvailable) : null,
        tiers,
      });
      continue;
    }

    if (entry.planKind !== "STANDARD") {
      continue;
    }

    const tiers = buildStandardTiers(entry, at);
    if (tiers.length === 0) {
      continue;
    }

    plans.push({
      planId: entry.id,
      planCode: entry.planCode,
      planKind: "STANDARD",
      offerKind: "STANDARD",
      sortOrder: entry.sortOrder,
      displayName: entry.displayName,
      description: entry.description,
      ...mapPlanMarketing(entry),
      trialLimits: null,
      tiers,
    });
  }

  plans.sort((a, b) => {
    if (a.sortOrder !== b.sortOrder) {
      return a.sortOrder - b.sortOrder;
    }
    return a.displayName.localeCompare(b.displayName, "es");
  });

  return {
    asOf: at.toISOString(),
    plans,
  };
};