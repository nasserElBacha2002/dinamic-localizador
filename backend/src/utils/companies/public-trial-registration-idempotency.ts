import { createHash } from "node:crypto";
import { normalizeEmail } from "../password";
import { normalizeDecimalString } from "../money-decimal";
import { normalizeArgentinaTaxId } from "./argentina-cuit";

export const computePublicTrialRegistrationDigest = (input: {
  companyName: string;
  defaultTimezone: string;
  taxIdNormalized: string;
  ownerName: string;
  ownerEmail: string;
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
  amount: string;
  currency: string;
  billingPeriod: string;
  priceKind: string;
  seatMin: number;
  seatMax: number | null;
}): string => {
  const stable = JSON.stringify({
    companyName: input.companyName.trim(),
    defaultTimezone: input.defaultTimezone.trim(),
    taxIdNormalized: normalizeArgentinaTaxId(input.taxIdNormalized),
    ownerName: input.ownerName.trim(),
    ownerEmail: normalizeEmail(input.ownerEmail),
    billingPlanId: input.billingPlanId.toLowerCase(),
    billingPlanTierId: input.billingPlanTierId.toLowerCase(),
    billingPlanPriceId: input.billingPlanPriceId.toLowerCase(),
    amount: normalizeDecimalString(input.amount) ?? input.amount,
    currency: input.currency.trim().toUpperCase(),
    billingPeriod: input.billingPeriod,
    priceKind: input.priceKind,
    seatMin: input.seatMin,
    seatMax: input.seatMax,
    flow: "FREE_TRIAL",
  });
  return createHash("sha256").update(stable).digest("hex");
};

export const hashTrialVerificationToken = (token: string): string =>
  createHash("sha256").update(token.trim()).digest("hex");