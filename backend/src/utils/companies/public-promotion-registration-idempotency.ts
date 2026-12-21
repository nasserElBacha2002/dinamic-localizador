import { createHash } from "node:crypto";
import type { BillingPeriod, BillingPriceKind } from "../../constants/billing-catalog";

const canonicalJson = (value: unknown): string => JSON.stringify(value);

export const computePublicPromotionRegistrationDigest = (input: {
  promotionId: string;
  promotionCode: string;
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
  billingPeriod: BillingPeriod;
  priceKind: BillingPriceKind;
  seatMin: number;
  seatMax: number | null;
}): string =>
  createHash("sha256")
    .update(
      canonicalJson({
        kind: "COMMERCIAL_PROMOTION",
        promotionId: input.promotionId.toLowerCase(),
        promotionCode: input.promotionCode.toUpperCase(),
        companyName: input.companyName.trim(),
        defaultTimezone: input.defaultTimezone.trim(),
        taxIdNormalized: input.taxIdNormalized,
        ownerName: input.ownerName.trim(),
        ownerEmail: input.ownerEmail.trim().toLowerCase(),
        billingPlanId: input.billingPlanId.toLowerCase(),
        billingPlanTierId: input.billingPlanTierId.toLowerCase(),
        billingPlanPriceId: input.billingPlanPriceId.toLowerCase(),
        amount: input.amount,
        currency: input.currency.toUpperCase(),
        billingPeriod: input.billingPeriod,
        priceKind: input.priceKind,
        seatMin: input.seatMin,
        seatMax: input.seatMax,
      }),
    )
    .digest("hex");