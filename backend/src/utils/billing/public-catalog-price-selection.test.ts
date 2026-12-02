import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BillingPlanPrice } from "../../types/billing-catalog";
import { selectPublicCatalogPriceOptions } from "./public-catalog-price-selection";

const price = (overrides: Partial<BillingPlanPrice>): BillingPlanPrice => ({
  id: overrides.id ?? "p1",
  billingPlanTierId: "t1",
  amount: overrides.amount ?? "100.000000",
  currency: overrides.currency ?? "USD",
  billingPeriod: overrides.billingPeriod ?? "MONTHLY",
  priceKind: overrides.priceKind ?? "REGULAR",
  effectiveFrom: overrides.effectiveFrom ?? "2026-01-01T00:00:00.000Z",
  effectiveTo: overrides.effectiveTo ?? null,
  createdAt: "2026-01-01T00:00:00.000Z",
});

describe("selectPublicCatalogPriceOptions", () => {
  const at = new Date("2026-06-15T12:00:00.000Z");

  it("prefers promotional over regular for the same applicability", () => {
    const selected = selectPublicCatalogPriceOptions(
      [
        price({ id: "reg", priceKind: "REGULAR", amount: "300.000000" }),
        price({ id: "promo", priceKind: "PROMOTIONAL", amount: "99.000000" }),
      ],
      at,
    );
    assert.equal(selected.length, 1);
    assert.equal(selected[0]?.id, "promo");
  });

  it("excludes future and expired prices", () => {
    const selected = selectPublicCatalogPriceOptions(
      [
        price({ id: "future", effectiveFrom: "2027-01-01T00:00:00.000Z" }),
        price({ id: "expired", effectiveTo: "2026-01-01T00:00:00.000Z" }),
        price({ id: "current" }),
      ],
      at,
    );
    assert.equal(selected.length, 1);
    assert.equal(selected[0]?.id, "current");
  });
});