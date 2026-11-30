import type { BillingPlanPrice } from "../types/billing-commercial-catalog";

export type CatalogPriceLifecycle = "current" | "future" | "expired";

const isActiveAt = (price: BillingPlanPrice, atMs: number): boolean => {
  const from = new Date(price.effectiveFrom).getTime();
  const to = price.effectiveTo ? new Date(price.effectiveTo).getTime() : null;
  if (Number.isNaN(from)) {
    return false;
  }
  return from <= atMs && (to === null || to > atMs);
};

export function classifyCatalogPriceLifecycle(
  price: BillingPlanPrice,
  referenceAt: Date = new Date(),
): CatalogPriceLifecycle {
  const atMs = referenceAt.getTime();
  const fromMs = new Date(price.effectiveFrom).getTime();
  const toMs = price.effectiveTo ? new Date(price.effectiveTo).getTime() : null;

  if (!Number.isNaN(fromMs) && fromMs > atMs) {
    return "future";
  }
  if (isActiveAt(price, atMs)) {
    return "current";
  }
  if (toMs !== null && !Number.isNaN(toMs) && toMs <= atMs) {
    return "expired";
  }
  if (!Number.isNaN(fromMs) && fromMs <= atMs) {
    return "expired";
  }
  return "expired";
}

export function sortCatalogPricesForHistory(
  prices: BillingPlanPrice[],
  referenceAt: Date = new Date(),
): BillingPlanPrice[] {
  return [...prices].sort((a, b) => {
    const lifeA = classifyCatalogPriceLifecycle(a, referenceAt);
    const lifeB = classifyCatalogPriceLifecycle(b, referenceAt);
    const rank: Record<CatalogPriceLifecycle, number> = { current: 0, future: 1, expired: 2 };
    const rankDiff = rank[lifeA] - rank[lifeB];
    if (rankDiff !== 0) {
      return rankDiff;
    }
    return new Date(b.effectiveFrom).getTime() - new Date(a.effectiveFrom).getTime();
  });
}