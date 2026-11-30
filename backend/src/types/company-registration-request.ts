import type { BillingPeriod, BillingPriceKind } from "../constants/billing-catalog";
import type { SimulatedCheckoutOutcome } from "../constants/public-commercial-checkout";

export const COMPANY_REGISTRATION_REQUEST_STATUSES = [
  "PENDING_REVIEW",
  "ACTIVATED",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;

export type CompanyRegistrationRequestStatus =
  (typeof COMPANY_REGISTRATION_REQUEST_STATUSES)[number];

export interface CompanyRegistrationRequest {
  id: string;
  status: CompanyRegistrationRequestStatus;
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
  offerValidatedAt: string;
  createdAt: string;
  updatedAt: string;
}