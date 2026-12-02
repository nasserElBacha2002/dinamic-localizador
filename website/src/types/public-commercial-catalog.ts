export type BillingPeriod = "MONTHLY" | "YEARLY";
export type BillingPriceKind = "REGULAR" | "PROMOTIONAL";
export type BillingPlanKind = "STANDARD" | "CUSTOM";

export interface PublicCommercialPriceOption {
  priceId: string;
  amount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  promotional: boolean;
  effectiveTo: string | null;
}

export interface PublicCommercialTierOffering {
  tierId: string;
  sortOrder: number;
  displayName: string;
  seatMin: number;
  seatMax: number | null;
  priceOptions: PublicCommercialPriceOption[];
}

export type PublicCommercialOfferKind = "TRIAL" | "CUSTOM" | "STANDARD";

export interface PublicCommercialTrialLimits {
  durationDays: number;
  seatMax: number;
  locationMax: number;
  requiresPaymentMethod: false;
  whatsappDailyTurns: number;
  whatsappWeeklyTurns: number;
  whatsappDailyOutbounds: number;
  whatsappWeeklyOutbounds: number;
  registrationAvailable: boolean;
}

export interface PublicCommercialPlanOffering {
  planId: string;
  planCode?: string;
  planKind: BillingPlanKind;
  offerKind?: PublicCommercialOfferKind;
  sortOrder: number;
  displayName: string;
  description: string | null;
  marketingBadge: string | null;
  marketingDrive: string | null;
  marketingDescription: string | null;
  marketingFeatures: string[];
  trialLimits?: PublicCommercialTrialLimits | null;
  tiers: PublicCommercialTierOffering[];
}

export interface PublicCommercialCatalogPayload {
  asOf: string;
  plans: PublicCommercialPlanOffering[];
}