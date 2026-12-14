import type { BillingPeriod, BillingPriceKind } from "./billing-commercial-catalog";

export { BILLING_PERIODS, BILLING_PRICE_KINDS } from "./billing-commercial-catalog";

export const BILLING_SUBSCRIPTION_STATUSES = ["SCHEDULED", "ACTIVE", "ENDED", "CANCELLED"] as const;
export type BillingSubscriptionStatus = (typeof BILLING_SUBSCRIPTION_STATUSES)[number];

export const COMMERCIAL_BENEFIT_KINDS = [
  "FIXED_FINAL_AMOUNT",
  "PERCENT_DISCOUNT",
  "FIXED_AMOUNT_DISCOUNT",
] as const;
export type CommercialBenefitKind = (typeof COMMERCIAL_BENEFIT_KINDS)[number];

export type CommercialBenefitLifecycle = "ACTIVE" | "FUTURE" | "ENDED";

export const COMMERCIAL_MODALITIES = [
  "TRIAL",
  "STANDARD",
  "CUSTOM",
  "EXEMPTION_TEMP",
  "EXEMPTION_PERM",
  "TRIAL_EXPIRED_READ_ONLY",
  "LEGACY_UNMARKED",
] as const;
export type CommercialModality = (typeof COMMERCIAL_MODALITIES)[number];

export interface CompanyBillingPolicy {
  companyId: string;
  isExempt: boolean;
  exemptionReason: string | null;
  requiresPayment: boolean;
  enforceSeatLimit: boolean;
  allowCommercialSuspension: boolean;
  commercialModality?: CommercialModality;
  operationalRestriction?:
    | "NONE"
    | "TRIAL_LIMITS"
    | "TRIAL_EXPIRED_READ_ONLY"
    | "FINANCIAL_PAYMENT_SUSPENDED";
  trialEndsAt?: string | null;
  trialStartedAt?: string | null;
  financialSuspensionActive?: boolean;
  financialSuspensionStartedAt?: string | null;
}

export type FinancialSuspensionPublicView = {
  active: boolean;
  startedAt: string | null;
};

export type FinancialSuspensionDetailedView = FinancialSuspensionPublicView & {
  operationalAccessRestricted: boolean;
  otherRestrictionsRemain: boolean;
  causalDebtByCurrency: Array<{
    currency: string;
    pendingBalance: string;
    obligationCount: number;
  }>;
  causalObligations: Array<{
    obligationId: string;
    pendingBalance: string;
    currency: string;
    dueAt: string;
  }>;
  historicalEpisodeObligations: Array<{
    obligationId: string;
    pendingBalance: string;
    currency: string;
    dueAt: string;
    episodeStartedAt: string;
    episodeResolvedAt: string | null;
  }>;
};

export interface BillingSubscription {
  id: string;
  companyId: string;
  billingPlanId: string;
  billingPlanTierId: string | null;
  subscriptionStatus: BillingSubscriptionStatus;
  effectiveFrom: string;
  effectiveTo: string | null;
  endedAt: string | null;
  adminRequestKey: string | null;
  adminRequestIdempotencyDigest: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BillingSubscriptionTerm {
  id: string;
  billingSubscriptionId: string;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  seatMin: number;
  seatMax: number | null;
  billingPlanId: string | null;
  billingPlanTierId: string | null;
  billingPlanPriceId: string | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  cancelledAt: string | null;
  commercialReference: string | null;
  commercialBenefitKind: CommercialBenefitKind | null;
  commercialBenefitBaseAmount: string | null;
  commercialBenefitDiscountPercent: string | null;
  commercialBenefitDiscountAmount: string | null;
  commercialBenefitReason: string | null;
  createdByUserId: string | null;
  adminRequestKey: string | null;
  adminRequestIdempotencyDigest: string | null;
  createdAt: string;
}

export interface ContractCatalogComparison {
  agreedAmount: string;
  catalogAmount: string | null;
  amountDiffersFromCatalog: boolean;
  agreedSeatMax: number | null;
  catalogSeatMax: number | null;
  seatCapacityDiffersFromCatalog: boolean;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
}

export interface CompanyCommercialContractView {
  companyId: string;
  billingPolicy: CompanyBillingPolicy;
  subscriptions: BillingSubscription[];
  currentSubscription: BillingSubscription | null;
  currentTerms: BillingSubscriptionTerm | null;
  termsHistory: BillingSubscriptionTerm[];
  catalogComparison: ContractCatalogComparison | null;
  isCustomPlan: boolean;
}

export interface CommercialBenefitView {
  termId: string;
  subscriptionId: string;
  companyId: string;
  kind: CommercialBenefitKind;
  baseAmount: string;
  finalAmount: string;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  seatMin: number;
  seatMax: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  reason: string;
  permanent: boolean;
  adminRequestKey: string | null;
  createdAt: string;
  status: CommercialBenefitLifecycle;
  lacksAgreedSuccessor: boolean;
}

export interface CompanyCommercialBenefitsView {
  active: CommercialBenefitView[];
  future: CommercialBenefitView[];
  ended: CommercialBenefitView[];
  withoutAgreedSuccessor: CommercialBenefitView[];
  history: CommercialBenefitView[];
}

export interface CreateNegotiatedAgreementInput {
  billingPlanId: string;
  billingPlanTierId?: string | null;
  subscriptionStatus?: "ACTIVE" | "SCHEDULED";
  effectiveFrom: string;
  effectiveTo?: string | null;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind?: BillingPriceKind;
  seatMin: number;
  seatMax?: number | null;
  commercialReference?: string | null;
  adminRequestKey?: string | null;
}

export interface ModifyContractualTermsInput {
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind?: BillingPriceKind;
  seatMin: number;
  seatMax?: number | null;
  effectiveFrom: string;
  effectiveTo?: string | null;
  commercialReference?: string | null;
  adminRequestKey?: string | null;
}

export interface RegisterCommercialBenefitInput {
  benefitKind: CommercialBenefitKind;
  baseAmount?: string | null;
  discountPercent?: string | null;
  discountAmount?: string | null;
  finalAgreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  seatMin: number;
  seatMax?: number | null;
  effectiveFrom: string;
  effectiveTo?: string | null;
  reason: string;
  adminRequestKey?: string | null;
}

export type BillingSubscriptionWithTerms = BillingSubscription & {
  terms: BillingSubscriptionTerm[];
  idempotentReplay?: boolean;
};

export type BillingSubscriptionTermResult = BillingSubscriptionTerm & {
  idempotentReplay?: boolean;
};

export const COMMERCIAL_ONBOARDING_MODALITIES = [
  "TRIAL",
  "STANDARD",
  "CUSTOM",
  "EXEMPTION_TEMP",
  "EXEMPTION_PERM",
] as const;
export type CommercialOnboardingModality = (typeof COMMERCIAL_ONBOARDING_MODALITIES)[number];

export const CONVERT_TRIAL_TARGETS = ["STANDARD", "CUSTOM", "EXEMPTION_TEMP", "EXEMPTION_PERM"] as const;
export type ConvertTrialTarget = (typeof CONVERT_TRIAL_TARGETS)[number];

export interface CommercialOnboardingSubscriptionTerms {
  billingPlanId: string;
  billingPlanTierId?: string | null;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind?: BillingPriceKind;
  seatMin: number;
  seatMax?: number | null;
  billingPlanPriceId?: string | null;
  effectiveFrom?: string;
  effectiveTo?: string | null;
}

export interface CommercialTemporaryExemptionInput {
  exemptionReason: string;
  expiresAt: string;
}

export interface CommercialOnboardingInput {
  company: import("./platform-company").CreatePlatformCompanyInput;
  modality: CommercialOnboardingModality;
  adminRequestKey?: string | null;
  trialEndsAt?: string | null;
  subscription?: CommercialOnboardingSubscriptionTerms;
  temporaryExemption?: CommercialTemporaryExemptionInput;
  permanentExemptionReason?: string | null;
}

export interface ExtendTrialInput {
  newTrialEndsAt: string;
  adminRequestKey?: string | null;
}

export interface ConvertTrialInput {
  target: ConvertTrialTarget;
  adminRequestKey?: string | null;
  paidTerms?: CommercialOnboardingSubscriptionTerms;
  temporaryExemption?: CommercialTemporaryExemptionInput;
  permanentExemptionReason?: string | null;
}

export interface GrantPermanentExemptionInput {
  exemptionReason: string;
}

export interface GrantTemporaryExemptionInput {
  exemptionReason: string;
  expiresAt: string;
}

export interface ExtendTemporaryExemptionInput {
  exemptionReason: string;
  expiresAt: string;
}

export interface RevokeTemporaryExemptionInput {
  at?: string;
}

export interface RevokePermanentExemptionInput {
  revocationReason: string;
  adminRequestKey?: string | null;
}

export interface CommercialOnboardingResult {
  company: {
    id: string;
    name: string;
    status: string;
    defaultTimezone: string;
  };
  invitationId: string;
  subscription: BillingSubscription | null;
  billingPolicy: CompanyBillingPolicy;
}

export type CompanyFinancialDebtAlert = {
  obligationId: string;
  pendingBalance: string;
  currency: string;
  dueAt: string;
  status: "PENDING" | "PARTIAL" | "PAID" | "OVERDUE";
  isOverdue: boolean;
};

export interface CompanyCommercialWorkspace {
  companyId: string;
  billingPolicy: CompanyBillingPolicy;
  trialDaysRemaining?: number | null;
  trialEndsAt?: string | null;
  trialStartedAt?: string | null;
  seatMax?: number | null;
  seatsUsed?: number | null;
  locationLimit?: number | null;
  locationsUsed?: number | null;
  contactHref?: string | null;
  financialDebtAlert?: CompanyFinancialDebtAlert | null;
  financialSuspensionPublic?: FinancialSuspensionPublicView | null;
  /** Open episode in persistence (may differ from effective restriction when exempt). */
  financialSuspensionRecord?: FinancialSuspensionPublicView | null;
  financialSuspensionView?: FinancialSuspensionDetailedView | null;
}