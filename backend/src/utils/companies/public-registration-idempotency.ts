import { createHash } from "node:crypto";
import type { SimulatedCheckoutOutcome } from "../../constants/public-commercial-checkout";
import { normalizeDecimalString } from "../money-decimal";
import { normalizeEmail } from "../password";

export type PublicRegistrationDigestInput = {
  companyName: string;
  defaultTimezone: string;
  ownerName: string;
  ownerEmail: string;
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
  agreedAmount: string;
  currency: string;
  billingPeriod: string;
  priceKind: string;
  seatMin: number;
  seatMax: number | null;
  simulationOutcome: SimulatedCheckoutOutcome;
};

const normalizeDigestPayload = (input: PublicRegistrationDigestInput) => ({
  companyName: input.companyName.trim(),
  defaultTimezone: input.defaultTimezone.trim(),
  ownerName: input.ownerName.trim(),
  ownerEmail: normalizeEmail(input.ownerEmail),
  billingPlanId: input.billingPlanId.toLowerCase(),
  billingPlanTierId: input.billingPlanTierId.toLowerCase(),
  billingPlanPriceId: input.billingPlanPriceId.toLowerCase(),
  agreedAmount: normalizeDecimalString(input.agreedAmount) ?? input.agreedAmount,
  currency: input.currency.trim().toUpperCase(),
  billingPeriod: input.billingPeriod,
  priceKind: input.priceKind,
  seatMin: input.seatMin,
  seatMax: input.seatMax,
  simulationOutcome: input.simulationOutcome,
});

export const computePublicRegistrationRequestDigest = (input: PublicRegistrationDigestInput): string => {
  const stable = JSON.stringify(normalizeDigestPayload(input));
  return createHash("sha256").update(stable).digest("hex");
};

export const computePublicRegistrationDigestFromConfirmedReview = (input: {
  companyName: string;
  defaultTimezone: string;
  ownerName: string;
  ownerEmail: string;
  confirmedCommercialReview: {
    billingPlanId: string;
    billingPlanTierId: string;
    billingPlanPriceId: string;
    amount: string;
    currency: string;
    billingPeriod: string;
    priceKind: string;
    seatMin: number;
    seatMax: number | null;
  };
  simulationOutcome: PublicRegistrationDigestInput["simulationOutcome"];
}): string =>
  computePublicRegistrationRequestDigest({
    companyName: input.companyName,
    defaultTimezone: input.defaultTimezone,
    ownerName: input.ownerName,
    ownerEmail: input.ownerEmail,
    billingPlanId: input.confirmedCommercialReview.billingPlanId,
    billingPlanTierId: input.confirmedCommercialReview.billingPlanTierId,
    billingPlanPriceId: input.confirmedCommercialReview.billingPlanPriceId,
    agreedAmount: input.confirmedCommercialReview.amount,
    currency: input.confirmedCommercialReview.currency,
    billingPeriod: input.confirmedCommercialReview.billingPeriod,
    priceKind: input.confirmedCommercialReview.priceKind,
    seatMin: input.confirmedCommercialReview.seatMin,
    seatMax: input.confirmedCommercialReview.seatMax,
    simulationOutcome: input.simulationOutcome,
  });