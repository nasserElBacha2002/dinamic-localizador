import { createHash } from "node:crypto";
import type { SimulatedCheckoutOutcome } from "../../constants/public-commercial-checkout";
import type { PublicRegistrationCheckoutChannel } from "../../constants/public-registration-checkout-channel";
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
  checkoutChannel: PublicRegistrationCheckoutChannel;
  simulationOutcome: SimulatedCheckoutOutcome | null;
  registrationTermsFingerprint?: string | null;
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
  checkoutChannel: input.checkoutChannel,
  simulationOutcome: input.simulationOutcome,
  registrationTermsFingerprint: input.registrationTermsFingerprint ?? null,
});

/** Pre–Fase 3 digest (simulation only): no checkoutChannel field. */
const normalizeLegacySimulationDigestPayload = (
  input: Omit<PublicRegistrationDigestInput, "checkoutChannel" | "registrationTermsFingerprint">,
) => ({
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

export const computeLegacySimulationRegistrationDigestFromConfirmedReview = (input: {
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
  simulationOutcome: SimulatedCheckoutOutcome;
}): string => {
  const stable = JSON.stringify(
    normalizeLegacySimulationDigestPayload({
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
    }),
  );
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
  checkoutChannel: PublicRegistrationCheckoutChannel;
  simulationOutcome: SimulatedCheckoutOutcome | null;
  registrationTermsFingerprint?: string | null;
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
    checkoutChannel: input.checkoutChannel,
    simulationOutcome: input.simulationOutcome,
    registrationTermsFingerprint: input.registrationTermsFingerprint ?? null,
  });

export const computePublicRegistrationDigestCandidatesFromConfirmedReview = (input: {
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
  checkoutChannel: PublicRegistrationCheckoutChannel;
  simulationOutcome: SimulatedCheckoutOutcome | null;
  registrationTermsFingerprint?: string | null;
}): string[] => {
  const primary = computePublicRegistrationDigestFromConfirmedReview(input);
  if (
    input.checkoutChannel === "CHECKOUT_SIMULATION" &&
    input.simulationOutcome != null
  ) {
    const legacy = computeLegacySimulationRegistrationDigestFromConfirmedReview({
      companyName: input.companyName,
      defaultTimezone: input.defaultTimezone,
      ownerName: input.ownerName,
      ownerEmail: input.ownerEmail,
      confirmedCommercialReview: input.confirmedCommercialReview,
      simulationOutcome: input.simulationOutcome,
    });
    if (legacy !== primary) {
      return [primary, legacy];
    }
  }
  return [primary];
};