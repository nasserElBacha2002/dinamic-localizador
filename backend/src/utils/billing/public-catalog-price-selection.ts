import type { BillingPlanPrice } from "../../types/billing-catalog";

const isPriceActiveAt = (price: BillingPlanPrice, at: Date): boolean => {
  const from = new Date(price.effectiveFrom);
  const to = price.effectiveTo ? new Date(price.effectiveTo) : null;
  return from.getTime() <= at.getTime() && (to === null || to.getTime() > at.getTime());
};

const applicabilityKey = (price: BillingPlanPrice): string =>
  `${price.currency}:${price.billingPeriod}`;

/**
 * Public catalog exposes only currently effective prices per applicability.
 * Promotional price wins over regular when both are active at the same instant.
 */
export const selectPublicCatalogPriceOptions = (
  prices: BillingPlanPrice[],
  at: Date = new Date(),
): BillingPlanPrice[] => {
  const active = prices.filter((price) => isPriceActiveAt(price, at));
  const byApplicability = new Map<string, BillingPlanPrice[]>();

  for (const price of active) {
    const key = applicabilityKey(price);
    const bucket = byApplicability.get(key) ?? [];
    bucket.push(price);
    byApplicability.set(key, bucket);
  }

  const selected: BillingPlanPrice[] = [];
  for (const bucket of byApplicability.values()) {
    const promotional = bucket.find((price) => price.priceKind === "PROMOTIONAL");
    if (promotional) {
      selected.push(promotional);
      continue;
    }
    const regular = bucket.find((price) => price.priceKind === "REGULAR");
    if (regular) {
      selected.push(regular);
    }
  }

  return selected.sort((a, b) => {
    if (a.billingPeriod !== b.billingPeriod) {
      return a.billingPeriod.localeCompare(b.billingPeriod);
    }
  return a.currency.localeCompare(b.currency);
  });
};