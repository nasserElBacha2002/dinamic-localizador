import { AppError } from "../../errors/app-error";
import type { ValidatedPublicCommercialOffer } from "../billing/public-commercial-offer";
import { normalizeDecimalString } from "../money-decimal";

export type ConfirmedCommercialReview = {
  billingPlanId: string;
  billingPlanTierId: string;
  billingPlanPriceId: string;
  amount: string;
  currency: string;
  billingPeriod: string;
  priceKind: string;
  seatMin: number;
  seatMax: number | null;
  validatedAt: string;
};

export const assertConfirmedCommercialReviewMatches = (
  offer: ValidatedPublicCommercialOffer,
  confirmed: ConfirmedCommercialReview,
): void => {
  const checks: Array<[boolean, string]> = [
    [offer.billingPlanId === confirmed.billingPlanId, "plan"],
    [offer.billingPlanTierId === confirmed.billingPlanTierId, "escalón"],
    [offer.billingPlanPriceId === confirmed.billingPlanPriceId, "precio"],
    [
      (normalizeDecimalString(offer.agreedAmount) ?? offer.agreedAmount) ===
        (normalizeDecimalString(confirmed.amount) ?? confirmed.amount),
      "importe",
    ],
    [offer.currency === confirmed.currency, "moneda"],
    [offer.billingPeriod === confirmed.billingPeriod, "periodicidad"],
    [offer.priceKind === confirmed.priceKind, "condición de precio"],
    [offer.seatMin === confirmed.seatMin, "capacidad mínima"],
    [(offer.seatMax ?? null) === (confirmed.seatMax ?? null), "capacidad máxima"],
  ];

  if (checks.every(([ok]) => ok)) {
    return;
  }

  throw new AppError(
    409,
    "PUBLIC_OFFER_PRICE_CHANGED",
    "Las condiciones comerciales cambiaron. Revisá el plan y confirmá de nuevo.",
  );
};