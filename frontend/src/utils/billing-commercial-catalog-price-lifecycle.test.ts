import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { BillingPlanPrice } from "../types/billing-commercial-catalog";
import {
  classifyCatalogPriceLifecycle,
  sortCatalogPricesForHistory,
} from "./billing-commercial-catalog-price-lifecycle";

const referenceAt = new Date("2027-06-01T12:00:00.000Z");

function price(partial: Partial<BillingPlanPrice> & Pick<BillingPlanPrice, "id" | "effectiveFrom">): BillingPlanPrice {
  return {
    billingPlanTierId: "tier-1",
    amount: "100.000000",
    currency: "USD",
    billingPeriod: "MONTHLY",
    priceKind: "REGULAR",
    effectiveTo: null,
    createdAt: partial.effectiveFrom,
    ...partial,
  };
}

describe("billing commercial catalog price lifecycle", () => {
  it("classifies current, future and expired rows", () => {
    const current = price({
      id: "c",
      effectiveFrom: "2027-01-01T00:00:00.000Z",
      effectiveTo: null,
    });
    const future = price({
      id: "f",
      effectiveFrom: "2028-01-01T00:00:00.000Z",
    });
    const expired = price({
      id: "e",
      effectiveFrom: "2026-01-01T00:00:00.000Z",
      effectiveTo: "2027-01-01T00:00:00.000Z",
    });

    assert.equal(classifyCatalogPriceLifecycle(current, referenceAt), "current");
    assert.equal(classifyCatalogPriceLifecycle(future, referenceAt), "future");
    assert.equal(classifyCatalogPriceLifecycle(expired, referenceAt), "expired");
  });

  it("orders history with current first", () => {
    const rows = sortCatalogPricesForHistory(
      [
        price({ id: "e", effectiveFrom: "2026-01-01T00:00:00.000Z", effectiveTo: "2027-01-01T00:00:00.000Z" }),
        price({ id: "f", effectiveFrom: "2028-01-01T00:00:00.000Z" }),
        price({ id: "c", effectiveFrom: "2027-01-01T00:00:00.000Z" }),
      ],
      referenceAt,
    );
    assert.deepEqual(rows.map((row) => row.id), ["c", "f", "e"]);
  });
});