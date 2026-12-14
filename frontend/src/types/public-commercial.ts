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

export interface PublicCommercialPlanOffering {
  planId: string;
  planKind: BillingPlanKind;
  sortOrder: number;
  displayName: string;
  description: string | null;
  tiers: PublicCommercialTierOffering[];
}

export interface PublicCommercialCatalogPayload {
  asOf: string;
  plans: PublicCommercialPlanOffering[];
}

export interface ValidatedPublicCommercialOffer {
  planDisplayName: string;
  tierDisplayName: string;
  amount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  promotional: boolean;
  seatMin: number;
  seatMax: number | null;
  validatedAt: string;
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
}

export type SimulatedCheckoutOutcome = "APPROVED" | "REJECTED" | "CANCELLED";

export interface ConfirmedCommercialReview {
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
  amount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  seatMin: number;
  seatMax: number | null;
  validatedAt: string;
}

export interface PublicCompanyRegistrationCheckoutResult {
  message: string;
  requestId: string;
  status: "ACTIVATED" | "REJECTED" | "CANCELLED";
  companyId?: string;
  ownerInvitationId?: string;
  ownerEmailMasked?: string;
  pendingSteps?: string[];
  emailVerificationSent?: boolean;
  initialObligationDueAt?: string;
}

export interface BillingFinancialBankInstructions {
  currency: string;
  holderName: string;
  bankName: string;
  accountType: string;
  accountNumber: string;
  alias: string | null;
  additionalInstructions: string | null;
}

export interface PublicCheckoutSimulationCapabilities {
  enabled: boolean;
  checkoutEnabled: boolean;
  simulationEnabled: boolean;
  bankTransferEnabled: boolean;
  paymentModality: "SIMULATION" | "BANK_TRANSFER" | "DISABLED";
  bankInstructions: BillingFinancialBankInstructions[] | null;
  registrationTermsText: string;
  registrationTermsFingerprint: string;
  initialObligationDueCalendarDays: number;
}

export type PublicRegistrationCheckoutChannel = "CHECKOUT_SIMULATION" | "BANK_TRANSFER";