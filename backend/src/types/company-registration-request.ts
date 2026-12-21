import type { BillingPeriod, BillingPriceKind } from "../constants/billing-catalog";
import type { SimulatedCheckoutOutcome } from "../constants/public-commercial-checkout";

export const COMPANY_REGISTRATION_REQUEST_STATUSES = [
  "PENDING_REVIEW",
  "PENDING_EMAIL_VERIFICATION",
  "ACTIVATED",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;

export type CompanyRegistrationRequestStatus =
  (typeof COMPANY_REGISTRATION_REQUEST_STATUSES)[number];

export const COMPANY_REGISTRATION_FLOWS = [
  "CHECKOUT_SIMULATION",
  "CHECKOUT_BANK_TRANSFER",
  "FREE_TRIAL",
  "COMMERCIAL_PROMOTION",
] as const;
export type CompanyRegistrationFlow = (typeof COMPANY_REGISTRATION_FLOWS)[number];

export interface CompanyRegistrationRequest {
  id: string;
  status: CompanyRegistrationRequestStatus;
  registrationFlow: CompanyRegistrationFlow;
  companyName: string;
  defaultTimezone: string;
  ownerName: string;
  ownerEmailNormalized: string;
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
  agreedAmount: string;
  currency: string;
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  seatMin: number;
  seatMax: number | null;
  commercialSnapshot: string;
  idempotencyKey: string;
  requestDigest: string;
  simulationOutcome: SimulatedCheckoutOutcome | null;
  companyId: string | null;
  billingSubscriptionId: string | null;
  taxIdNormalized: string | null;
  emailVerifiedAt: string | null;
  trialProvisionedAt: string | null;
  offerValidatedAt: string;
  createdAt: string;
  updatedAt: string;
}

/** Server-only fields; never expose outside service layer. */
export type CompanyRegistrationRequestWithSecrets = CompanyRegistrationRequest & {
  ownerPasswordHash: string | null;
  emailVerificationTokenHash: string | null;
  emailVerificationTokenExpiresAt: string | null;
};